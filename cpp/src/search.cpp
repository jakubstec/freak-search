#include <freak/search.h>

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <limits>
#include <span>
#include <utility>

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

std::vector<MatchRange> remap_field_ranges(
    const Snapshot& snapshot, std::size_t field_index, std::span<const MatchRange> norm_ranges) {
  const SnapshotField& field = snapshot.fields[field_index];
  if (!field.has_index_map()) {
    return std::vector<MatchRange>(norm_ranges.begin(), norm_ranges.end());
  }

  const std::span<const std::uint32_t> map = snapshot.field_index_map(field_index);
  std::vector<MatchRange> out;
  out.reserve(norm_ranges.size());
  for (const MatchRange& r : norm_ranges) {
    std::size_t end_norm = r.end;
    while (end_norm + 1u < map.size() && map[end_norm + 1u] == map[r.end]) {
      ++end_norm;
    }
    const std::uint32_t next_src =
        (end_norm + 1u < map.size()) ? map[end_norm + 1u] : field.source_utf16_length;
    const std::uint32_t orig_start = map[r.start];
    const std::uint32_t orig_end = next_src - 1u;
    if (!out.empty() && orig_start <= out.back().end + 1u) {
      out.back().end = std::max(out.back().end, orig_end);
    } else {
      out.push_back({orig_start, orig_end});
    }
  }
  return out;
}

std::vector<SearchHit> search_impl(
    const Snapshot& snapshot,
    std::string_view query,
    const SearchOptions& options,
    ThreadPool* pool,
    SearchScratch& scratch) {
  if (options.limit.has_value() && *options.limit == 0u) return {};
  const std::size_t record_count = snapshot.record_count();
  if (record_count == 0u) return {};

  if (is_blank_utf8(query)) {
    const std::size_t out_count =
        options.limit.has_value() ? std::min(*options.limit, record_count) : record_count;
    std::vector<SearchHit> hits;
    hits.reserve(out_count);
    for (std::size_t i = 0; i < out_count; ++i) {
      hits.push_back({static_cast<std::uint32_t>(i), snapshot.ids[i], 0.0, {}});
    }
    return hits;
  }

  const std::size_t field_count = snapshot.field_count();
  if (field_count == 0u) return {};
  if (options.max_score.has_value() && !(*options.max_score >= 0.0)) return {};

  normalize_utf8_into(query, snapshot.normalize_options, scratch.query_units);
  scratch.searcher.reset(
      std::u16string_view(scratch.query_units.data(), scratch.query_units.size()),
      to_bitap_options(options, false));
  if (!scratch.searcher.is_valid()) return {};

  // Phase 1: scan every indexed field into the flat per-field score array without locking.
  scratch.field_scores.resize(field_count);
  if (pool == nullptr || pool->thread_count() <= 1u || field_count < kParallelFieldThreshold) {
    for (std::size_t f = 0; f < field_count; ++f) {
      const BitapResult match = scratch.searcher.search_in(snapshot.field_text(f), scratch.bitap);
      scratch.field_scores[f] = match.is_match ? match.score : kNoFieldMatch;
    }
  } else {
    const std::size_t workers = pool->thread_count();
    if (scratch.worker_bitap.size() < workers) scratch.worker_bitap.resize(workers);
    const BitapSearcher& searcher = scratch.searcher;
    WorkerBitapScratch* const bitap_slots = scratch.worker_bitap.data();
    double* const scores = scratch.field_scores.data();
    pool->parallel_for(
        field_count,
        kFieldChunkSize,
        [&snapshot, &searcher, bitap_slots, scores](
            std::size_t worker_index, std::size_t begin, std::size_t end) {
          BitapScratch& local_bitap = bitap_slots[worker_index].bitap;
          for (std::size_t f = begin; f < end; ++f) {
            const BitapResult match = searcher.search_in(snapshot.field_text(f), local_bitap);
            scores[f] = match.is_match ? match.score : kNoFieldMatch;
          }
        });
  }

  // Phase 2: fold per-record field runs, filter by `max_score`, and select top-K via max-heap.
  const bool use_heap = options.limit.has_value() && *options.limit < record_count;
  const std::size_t heap_cap = use_heap ? *options.limit : record_count;
  scratch.scored_records.clear();
  scratch.scored_records.reserve(heap_cap);

  const auto& fields = snapshot.fields;
  const auto& keys = snapshot.keys;
  for (std::size_t f = 0; f < field_count;) {
    const std::size_t field_begin = f;
    const std::uint32_t rec = fields[f].record_index;
    double record_score = 1.0;
    bool matched = false;
    for (; f < field_count && fields[f].record_index == rec; ++f) {
      const double field_score = scratch.field_scores[f];
      if (field_score < 0.0) continue;
      matched = true;
      const double base = (field_score == 0.0) ? DBL_EPSILON : field_score;
      record_score *= std::pow(base, keys[fields[f].key_index].weight * fields[f].norm);
    }
    if (!matched) continue;
    if (options.max_score.has_value() && !(record_score <= *options.max_score)) continue;

    const ScoredRecord candidate{rec, field_begin, f, record_score};
    if (!use_heap) {
      scratch.scored_records.push_back(candidate);
    } else if (scratch.scored_records.size() < heap_cap) {
      scratch.scored_records.push_back(candidate);
      sift_up_worst(scratch.scored_records, scratch.scored_records.size() - 1u);
    } else if (is_better_record(candidate, scratch.scored_records[0])) {
      scratch.scored_records[0] = candidate;
      sift_down_worst(scratch.scored_records, 0u);
    }
  }
  if (scratch.scored_records.empty()) return {};

  std::sort(scratch.scored_records.begin(), scratch.scored_records.end(), is_better_record);

  // Phase 3: materialize hits and remap match ranges only for the selected top-K records.
  if (options.include_matches) scratch.searcher.set_include_matches(true);
  std::vector<SearchHit> hits;
  hits.reserve(scratch.scored_records.size());
  for (const ScoredRecord& r : scratch.scored_records) {
    SearchHit hit{r.record_index, snapshot.ids[r.record_index], r.score, {}};
    if (options.include_matches) {
      std::size_t matched_fields = 0;
      for (std::size_t f = r.field_begin; f < r.field_end; ++f) {
        if (scratch.field_scores[f] >= 0.0) ++matched_fields;
      }
      hit.matches.reserve(matched_fields);
      for (std::size_t f = r.field_begin; f < r.field_end; ++f) {
        if (scratch.field_scores[f] < 0.0) continue;
        const BitapResult match = scratch.searcher.search_in(snapshot.field_text(f), scratch.bitap);
        hit.matches.push_back(
            {keys[fields[f].key_index].name, remap_field_ranges(snapshot, f, match.indices)});
      }
    }
    hits.push_back(std::move(hit));
  }
  return hits;
}

}  // namespace

std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, SearchScratch& s) {
  return search_impl(snapshot, query, options, nullptr, s);
}

std::vector<SearchHit> search(
    const Snapshot& s, std::string_view q, const SearchOptions& opts, ThreadPool& p, SearchScratch& sc) {
  return search_impl(s, q, opts, &p, sc);
}

std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options) {
  SearchScratch scratch;
  return search(snapshot, query, options, scratch);
}

std::vector<SearchHit> Index::search(
    std::string_view query, const SearchOptions& options) const {
  const auto snap = snapshot_.load();
  if (!snap) return {};
  std::lock_guard<std::mutex> lock(search_mutex_);
  return freak::search(*snap, query, options, pool_, scratch_);
}

}  // namespace freak
