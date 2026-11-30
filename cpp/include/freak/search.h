#pragma once

#include <freak/bitap.h>
#include <freak/snapshot.h>

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace freak {

struct SearchOptions {
  std::uint32_t location = 0;
  double threshold = 0.6;
  std::uint32_t distance = 100;
  bool ignore_location = true;
  bool find_all_matches = false;
  std::uint32_t min_match_char_length = 1;
  bool include_matches = true;
  std::optional<std::size_t> limit = std::nullopt;
  std::optional<double> max_score = std::nullopt;
};

struct FieldMatch {
  std::string key;
  std::vector<MatchRange> indices;

  friend bool operator==(const FieldMatch&, const FieldMatch&) = default;
};

struct SearchHit {
  std::uint32_t record_index = 0;
  std::string id;
  double score = 1.0;
  std::vector<FieldMatch> matches;

  friend bool operator==(const SearchHit&, const SearchHit&) = default;
};

struct ScoredRecord {
  std::uint32_t record_index = 0;
  std::size_t field_begin = 0;
  std::size_t field_end = 0;
  double score = 1.0;
};

struct SearchScratch {
  std::vector<char16_t> query_units;
  BitapSearcher searcher;
  BitapScratch bitap;
  std::vector<double> field_scores;
  std::vector<ScoredRecord> scored_records;
};

std::vector<SearchHit> search(
    const Snapshot& snapshot,
    std::string_view query,
    const SearchOptions& options,
    SearchScratch& scratch);

std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options = {});

}  // namespace freak
