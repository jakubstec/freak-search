#include <freak/search.h>

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <limits>
#include <utility>

namespace freak {
namespace {

static_assert(DBL_EPSILON == std::numeric_limits<double>::epsilon());

// Bitap field scores are non-negative; negative marks a non-matching field.
constexpr double kNoFieldMatch = -1.0;

BitapOptions to_bitap_options(const SearchOptions& options) noexcept {
  return {
      options.location,
      options.threshold,
      options.distance,
      options.ignore_location,
      options.find_all_matches,
      options.min_match_char_length,
      false,
  };
}

}  // namespace

std::vector<SearchHit> search(
    const Snapshot& snapshot,
    std::string_view query,
    const SearchOptions& options,
    SearchScratch& scratch) {
  if (options.limit.has_value() && *options.limit == 0u) return {};
  const std::size_t field_count = snapshot.field_count();
  if (field_count == 0u || is_blank_utf8(query)) return {};

  normalize_utf8_into(query, snapshot.normalize_options, scratch.query_units);
  scratch.searcher.reset(
      std::u16string_view(scratch.query_units.data(), scratch.query_units.size()),
      to_bitap_options(options));
  if (!scratch.searcher.is_valid()) return {};

  // Phase 1: scan every indexed field into the flat per-field score array.
  scratch.field_scores.resize(field_count);
  for (std::size_t f = 0; f < field_count; ++f) {
    const BitapResult match = scratch.searcher.search_in(snapshot.field_text(f), scratch.bitap);
    scratch.field_scores[f] = match.is_match ? match.score : kNoFieldMatch;
  }

  // Phase 2: fold contiguous per-record field runs into `∏ score_field^(weight * norm)`.
  scratch.scored_records.clear();
  scratch.scored_records.reserve(snapshot.record_count());
  const auto& fields = snapshot.fields;
  const auto& keys = snapshot.keys;
  for (std::size_t f = 0; f < field_count;) {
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
    if (matched) scratch.scored_records.push_back({rec, record_score});
  }
  if (scratch.scored_records.empty()) return {};

  std::sort(
      scratch.scored_records.begin(),
      scratch.scored_records.end(),
      [](const ScoredRecord& a, const ScoredRecord& b) noexcept {
        return a.score != b.score ? a.score < b.score : a.record_index < b.record_index;
      });

  const std::size_t out_count = options.limit.has_value()
                                    ? std::min(*options.limit, scratch.scored_records.size())
                                    : scratch.scored_records.size();
  std::vector<SearchHit> hits;
  hits.reserve(out_count);
  for (std::size_t i = 0; i < out_count; ++i) {
    const ScoredRecord& r = scratch.scored_records[i];
    hits.push_back({r.record_index, snapshot.ids[r.record_index], r.score});
  }
  return hits;
}

std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options) {
  SearchScratch scratch;
  return search(snapshot, query, options, scratch);
}

}  // namespace freak
