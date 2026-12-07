#include <freak/search.h>

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <limits>
#include <span>
#include <utility>

#include "match_ranges.h"

namespace freak {
namespace {

static_assert(DBL_EPSILON == std::numeric_limits<double>::epsilon());

// Bitap field scores are non-negative; negative marks a non-matching field.
constexpr double kNoFieldMatch = -1.0;

BitapOptions to_bitap_options(const SearchOptions& options, bool include_matches) noexcept {
  return {
      options.location,
      options.threshold,
      options.distance,
      options.ignore_location,
      options.find_all_matches,
      options.min_match_char_length,
      include_matches,
  };
}

constexpr bool is_better_record(const ScoredRecord& a, const ScoredRecord& b) noexcept {
  return a.score != b.score ? a.score < b.score : a.record_index < b.record_index;
}

void sift_up_worst(std::vector<ScoredRecord>& heap, std::size_t idx) noexcept {
  while (idx > 0u) {
    const std::size_t parent = (idx - 1u) / 2u;
    if (!is_better_record(heap[parent], heap[idx])) break;
    std::swap(heap[parent], heap[idx]);
    idx = parent;
  }
}

void sift_down_worst(std::vector<ScoredRecord>& heap, std::size_t idx) noexcept {
  const std::size_t n = heap.size();
  const std::size_t half = n / 2u;
  while (idx < half) {
    const std::size_t left = 2u * idx + 1u;
    const std::size_t right = left + 1u;
    const std::size_t worst_child =
        (right < n && is_better_record(heap[left], heap[right])) ? right : left;
    if (!is_better_record(heap[idx], heap[worst_child])) break;
    std::swap(heap[idx], heap[worst_child]);
    idx = worst_child;
  }
}

void append_remapped_ranges(
    const Snapshot& snapshot,
    std::size_t field_index,
    std::span<const MatchRange> norm_ranges,
    std::vector<MatchRange>& out) {
  const SnapshotField& field = snapshot.fields[field_index];
  if (!field.has_index_map()) {
    out.insert(out.end(), norm_ranges.begin(), norm_ranges.end());
    return;
  }

  const std::span<const std::uint32_t> map = snapshot.field_index_map(field_index);
  const std::size_t first = out.size();
  for (const MatchRange& r : norm_ranges) {
    std::size_t end_norm = r.end;
    while (end_norm + 1u < map.size() && map[end_norm + 1u] == map[r.end]) {
      ++end_norm;
    }
    const std::uint32_t next_src =
        (end_norm + 1u < map.size()) ? map[end_norm + 1u] : field.source_utf16_length;
    const std::uint32_t orig_start = map[r.start];
    const std::uint32_t orig_end = next_src - 1u;
    if (out.size() > first && orig_start <= out.back().end + 1u) {
      out.back().end = std::max(out.back().end, orig_end);
    } else {
      out.push_back({orig_start, orig_end});
    }
  }
}

bool prepare_terms(std::string_view query, NormalizeOptions options, CancelToken cancel, SearchScratch& scratch) {
  scratch.terms.clear();
  std::size_t term_begin = 0;
  std::size_t offset = 0;
  while (offset < query.size()) {
    if (cancel.is_cancelled()) return false;
    const std::size_t cp_begin = offset;
    if (!is_js_whitespace(decode_utf8_code_point(query, offset))) continue;
    if (cp_begin > term_begin) {
      scratch.terms.push_back(normalize_utf8(query.substr(term_begin, cp_begin - term_begin), options));
      if (scratch.terms.back().empty()) return false;
    }
    term_begin = offset;
  }
  if (term_begin < offset) {
    scratch.terms.push_back(normalize_utf8(query.substr(term_begin), options));
    if (scratch.terms.back().empty()) return false;
  }
  std::sort(scratch.terms.begin(), scratch.terms.end());
  scratch.terms.erase(std::unique(scratch.terms.begin(), scratch.terms.end()), scratch.terms.end());
  return !cancel.is_cancelled();
}

template <bool kSkipRejected = false>
bool scan_fields(const Snapshot& snapshot, CancelToken cancel, ThreadPool* pool, SearchScratch& scratch) {
  const std::size_t field_count = snapshot.field_count();
  scratch.field_scores.resize(field_count);
  const BitapSearcher& searcher = scratch.searcher;
  double* const scores = scratch.field_scores.data();
  const double* const sums = scratch.term_score_sums.data();
  const auto scan_chunk = [&](
      BitapScratch& bitap, std::size_t begin, std::size_t end) {
    std::size_t scanned = 0;
    for (std::size_t f = begin; f < end; ++f) {
      if constexpr (kSkipRejected) {
        if (sums[snapshot.fields[f].record_index] < 0.0) continue;
        ++scanned;
      }
      const BitapResult match = searcher.search_in(snapshot.field_text(f), bitap);
      scores[f] = match.is_match ? match.score : kNoFieldMatch;
    }
    return kSkipRejected ? scanned : end - begin;
  };
  if (pool == nullptr || pool->thread_count() <= 1u || field_count < kParallelFieldThreshold) {
    for (std::size_t begin = 0; begin < field_count; begin += kFieldChunkSize) {
      if (cancel.is_cancelled()) return false;
      const std::size_t end = std::min(field_count, begin + kFieldChunkSize);
      scratch.last_scanned_fields += scan_chunk(scratch.bitap, begin, end);
    }
    return !cancel.is_cancelled();
  }

  const std::size_t workers = pool->thread_count();
  if (scratch.worker_bitap.size() < workers) scratch.worker_bitap.resize(workers);
  for (auto& slot : scratch.worker_bitap) slot.scanned_fields = 0;
  WorkerBitapScratch* const bitap_slots = scratch.worker_bitap.data();
  const bool completed = pool->try_parallel_for(field_count, kFieldChunkSize,
      [&scan_chunk, bitap_slots, cancel](std::size_t w, std::size_t begin, std::size_t end) {
        if (cancel.is_cancelled()) return false;
        WorkerBitapScratch& slot = bitap_slots[w];
        slot.scanned_fields += scan_chunk(slot.bitap, begin, end);
        return true;
      });
  for (std::size_t w = 0; w < workers; ++w) scratch.last_scanned_fields += scratch.worker_bitap[w].scanned_fields;
  return completed && !cancel.is_cancelled();
}

template <bool kSkipRejected = false, typename ConsumeRecord>
bool fold_field_scores(
    const Snapshot& snapshot, CancelToken cancel, SearchScratch& scratch, ConsumeRecord consume) {
  const auto& fields = snapshot.fields;
  const auto& keys = snapshot.keys;
  for (std::size_t f = 0; f < fields.size();) {
    const std::size_t begin = f;
    const std::uint32_t record = fields[f].record_index;
    const bool rejected = kSkipRejected && scratch.term_score_sums[record] < 0.0;
    double score = 1.0;
    bool matched = false;
    for (; f < fields.size() && fields[f].record_index == record; ++f) {
      if ((f & (kFieldChunkSize - 1u)) == 0u && cancel.is_cancelled()) return false;
      if (rejected) continue;
      const double field_score = scratch.field_scores[f];
      if (field_score < 0.0) continue;
      matched = true;
      const double base = (field_score == 0.0) ? DBL_EPSILON : field_score;
      score *= std::pow(base, keys[fields[f].key_index].weight * fields[f].norm);
    }
    if (!rejected) consume(ScoredRecord{record, begin, f, matched ? score : kNoFieldMatch});
  }
  return !cancel.is_cancelled();
}

void select_record(
    const ScoredRecord& candidate, const SearchOptions& options, std::size_t heap_cap,
    bool use_heap, std::vector<ScoredRecord>& records) {
  if (candidate.score < 0.0 || (options.max_score && !(candidate.score <= *options.max_score))) return;
  if (!use_heap) {
    records.push_back(candidate);
  } else if (records.size() < heap_cap) {
    records.push_back(candidate);
    sift_up_worst(records, records.size() - 1u);
  } else if (is_better_record(candidate, records.front())) {
    records.front() = candidate;
    sift_down_worst(records, 0u);
  }
}

// A second pass computes ranges only for the final ranked records. Each selected
// field has one output slot, shared by every matching term.
bool collect_term_ranges(
    const Snapshot& snapshot, const SearchOptions& options, CancelToken cancel,
    SearchScratch& scratch, std::vector<SearchHit>& hits) {
  for (std::size_t i = 0; i < hits.size(); ++i) {
    if ((i & (kFieldChunkSize - 1u)) == 0u && cancel.is_cancelled()) return false;
    const auto& record = scratch.scored_records[i];
    auto& matches = hits[i].matches;
    matches.reserve(record.field_end - record.field_begin);
    for (std::size_t f = record.field_begin; f < record.field_end; ++f) {
      matches.push_back({snapshot.keys[snapshot.fields[f].key_index].name, {}});
    }
  }
  for (const auto& term : scratch.terms) {
    if (cancel.is_cancelled()) return false;
    scratch.searcher.reset(term, to_bitap_options(options, true));
    std::size_t scanned = 0;
    for (std::size_t i = 0; i < hits.size(); ++i) {
      const auto& record = scratch.scored_records[i];
      for (std::size_t f = record.field_begin; f < record.field_end; ++f) {
        if ((scanned++ & (kFieldChunkSize - 1u)) == 0u && cancel.is_cancelled()) return false;
        const BitapResult match = scratch.searcher.search_in(snapshot.field_text(f), scratch.bitap);
        if (!match.is_match) continue;
        append_remapped_ranges(snapshot, f, match.indices, hits[i].matches[f - record.field_begin].indices);
      }
    }
  }
  for (std::size_t i = 0; i < hits.size(); ++i) {
    if ((i & (kFieldChunkSize - 1u)) == 0u && cancel.is_cancelled()) return false;
    auto& matches = hits[i].matches;
    std::erase_if(matches, [](const FieldMatch& match) { return match.indices.empty(); });
    for (auto& match : matches) detail::sort_and_merge_ranges(match.indices);
  }
  return !cancel.is_cancelled();
}

SearchResult search_impl(
    const Snapshot& snapshot,
    std::string_view query,
    const SearchOptions& options,
    CancelToken cancel,
    ThreadPool* pool,
    SearchScratch& scratch) {
  scratch.last_scanned_fields = 0;
  const auto cancelled = [&]() noexcept { return SearchResult{SearchStatus::Cancelled, cancel.generation, {}}; };
  const auto finish = [&](std::vector<SearchHit> hits = {}) noexcept {
    return cancel.is_cancelled() ? cancelled() : SearchResult{SearchStatus::Completed, cancel.generation, std::move(hits)};
  };
  if (cancel.is_cancelled()) return cancelled();
  if (options.limit.has_value() && *options.limit == 0u) return finish();
  const std::size_t record_count = snapshot.record_count();
  if (record_count == 0u) return finish();

  if (is_blank_utf8(query)) {
    const std::size_t out_count =
        options.limit.has_value() ? std::min(*options.limit, record_count) : record_count;
    std::vector<SearchHit> hits;
    hits.reserve(out_count);
    for (std::size_t i = 0; i < out_count; ++i) {
      if ((i & (kFieldChunkSize - 1u)) == 0u && cancel.is_cancelled()) return cancelled();
      hits.push_back({static_cast<std::uint32_t>(i), snapshot.ids[i], 0.0, {}});
    }
    return finish(std::move(hits));
  }

  const std::size_t field_count = snapshot.field_count();
  if (field_count == 0u) return finish();
  if (options.max_score.has_value() && !(*options.max_score >= 0.0)) return finish();

  std::u16string_view pattern;
  bool multiple_terms = false;
  if (options.query_mode == QueryMode::AllTerms) {
    if (!prepare_terms(query, snapshot.normalize_options, cancel, scratch) || scratch.terms.empty()) return finish();
    multiple_terms = scratch.terms.size() > 1u;
    pattern = scratch.terms.front();
  } else {
    normalize_utf8_into(query, snapshot.normalize_options, scratch.query_units);
    if (scratch.query_units.empty()) return finish();
    pattern = std::u16string_view(scratch.query_units.data(), scratch.query_units.size());
  }

  const bool use_heap = options.limit.has_value() && *options.limit < record_count;
  const std::size_t heap_cap = use_heap ? *options.limit : record_count;
  const auto prepare_ranking = [&] {
    scratch.scored_records.clear();
    scratch.scored_records.reserve(heap_cap);
  };
  const auto select = [&](const ScoredRecord& record) {
    select_record(record, options, heap_cap, use_heap, scratch.scored_records);
  };

  if (multiple_terms) {
    // Reuse a single field score buffer. A negative sum excludes the record
    // from later scans, while nonnegative sums carry the arithmetic mean.
    scratch.term_score_sums.assign(record_count, 0.0);
    for (std::size_t t = 0; t < scratch.terms.size(); ++t) {
      if (cancel.is_cancelled()) return cancelled();
      scratch.searcher.reset(scratch.terms[t], to_bitap_options(options, false));
      if (!scratch.searcher.is_valid()) return finish();
      if (!scan_fields<true>(snapshot, cancel, pool, scratch)) return cancelled();

      const bool last_term = t + 1u == scratch.terms.size();
      if (last_term) prepare_ranking();
      bool any_matched = false;
      const bool folded = fold_field_scores<true>(snapshot, cancel, scratch, [&](ScoredRecord record) {
        double& sum = scratch.term_score_sums[record.record_index];
        if (record.score < 0.0) {
          sum = kNoFieldMatch;
          return;
        }
        any_matched = true;
        sum += record.score;
        if (last_term) {
          record.score = sum / static_cast<double>(scratch.terms.size());
          select(record);
        }
      });
      if (!folded) return cancelled();
      if (!any_matched) return finish();
    }
  } else {
    scratch.searcher.reset(pattern, to_bitap_options(options, false));
    if (!scratch.searcher.is_valid()) return finish();
    if (!scan_fields(snapshot, cancel, pool, scratch)) return cancelled();
    prepare_ranking();
    if (!fold_field_scores(snapshot, cancel, scratch, select)) return cancelled();
  }
  if (scratch.scored_records.empty()) return finish();
  if (cancel.is_cancelled()) return cancelled();

  std::sort(scratch.scored_records.begin(), scratch.scored_records.end(), is_better_record);

  // Phase 3: materialize hits and remap match ranges only for the selected top-K records.
  if (options.include_matches && !multiple_terms) scratch.searcher.set_include_matches(true);
  const auto& fields = snapshot.fields;
  const auto& keys = snapshot.keys;
  std::vector<SearchHit> hits;
  hits.reserve(scratch.scored_records.size());
  for (std::size_t i = 0; i < scratch.scored_records.size(); ++i) {
    if ((i & (kFieldChunkSize - 1u)) == 0u && cancel.is_cancelled()) return cancelled();
    const ScoredRecord& r = scratch.scored_records[i];
    SearchHit hit{r.record_index, snapshot.ids[r.record_index], r.score, {}};
    if (options.include_matches && !multiple_terms) {
      std::size_t matched_fields = 0;
      for (std::size_t f = r.field_begin; f < r.field_end; ++f) {
        if (scratch.field_scores[f] >= 0.0) ++matched_fields;
      }
      hit.matches.reserve(matched_fields);
      for (std::size_t f = r.field_begin; f < r.field_end; ++f) {
        if (scratch.field_scores[f] < 0.0) continue;
        const BitapResult match = scratch.searcher.search_in(snapshot.field_text(f), scratch.bitap);
        auto& field_match = hit.matches.emplace_back(FieldMatch{keys[fields[f].key_index].name, {}});
        field_match.indices.reserve(match.indices.size());
        append_remapped_ranges(snapshot, f, match.indices, field_match.indices);
      }
    }
    hits.push_back(std::move(hit));
  }
  if (options.include_matches && multiple_terms && !collect_term_ranges(snapshot, options, cancel, scratch, hits)) {
    return cancelled();
  }
  return finish(std::move(hits));
}

}  // namespace

std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, SearchScratch& s) {
  return search_impl(snapshot, query, options, {}, nullptr, s).hits;
}

std::vector<SearchHit> search(
    const Snapshot& s, std::string_view q, const SearchOptions& opts, ThreadPool& p, SearchScratch& sc) {
  return search_impl(s, q, opts, {}, &p, sc).hits;
}

std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options) {
  SearchScratch scratch;
  return search(snapshot, query, options, scratch);
}

SearchResult search_cancellable(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, CancelToken cancel, SearchScratch& s) {
  return search_impl(snapshot, query, options, cancel, nullptr, s);
}

SearchResult search_cancellable(
    const Snapshot& s, std::string_view q, const SearchOptions& opts, CancelToken cancel, ThreadPool& p, SearchScratch& sc) {
  return search_impl(s, q, opts, cancel, &p, sc);
}

SearchResult search_cancellable(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, CancelToken cancel) {
  SearchScratch scratch;
  return search_cancellable(snapshot, query, options, cancel, scratch);
}

std::size_t Index::last_scanned_fields() const noexcept {
  std::lock_guard<std::mutex> lock(search_mutex_);
  return scratch_.last_scanned_fields;
}

std::vector<SearchHit> Index::search(std::string_view query, const SearchOptions& options) const {
  std::lock_guard<std::mutex> lock(search_mutex_);
  const auto snap = snapshot_.load();
  return snap ? freak::search(*snap, query, options, pool_, scratch_) : std::vector<SearchHit>{};
}

SearchResult Index::search_cancellable(std::string_view query, const SearchOptions& options) const {
  return search_cancellable(query, generation_.next(), options);
}

SearchResult Index::search_cancellable(
    std::string_view query, std::uint64_t generation, const SearchOptions& options) const {
  const CancelToken cancel{&generation_, generation};
  if (cancel.is_cancelled()) return {SearchStatus::Cancelled, generation, {}};
  std::lock_guard<std::mutex> lock(search_mutex_);
  if (cancel.is_cancelled()) return {SearchStatus::Cancelled, generation, {}};
  const auto snap = snapshot_.load();
  if (!snap) return {SearchStatus::Completed, generation, {}};
  return freak::search_cancellable(*snap, query, options, cancel, pool_, scratch_);
}

}  // namespace freak
