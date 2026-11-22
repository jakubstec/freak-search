#include "bitap.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <unordered_map>

namespace poc {

float fuse_compute_score(const std::vector<FieldMatchScore>& matches) {
  float total_score = 1.0f;
  for (const FieldMatchScore& match : matches) {
    float score = match.score;
    if (score == 0.0f && match.weight > 0.0f) {
      score = std::numeric_limits<float>::epsilon();
    }
    total_score *= std::pow(score, match.weight * match.norm);
  }
  return total_score;
}

BitapResult bitap_match_field(const uint8_t* text, size_t text_len, const uint8_t* pattern,
                              size_t pattern_len, float threshold) {
  BitapOptions opts;
  opts.threshold = threshold;
  opts.ignore_location = true;
  BitapSearcher searcher(pattern, pattern_len, opts);
  return searcher.search_in(text, text_len);
}

std::vector<Hit> bitap_search(const Snapshot& snap, const std::vector<uint8_t>& query,
                              float threshold, uint32_t limit) {
  if (query.empty()) {
    return {};
  }

  BitapOptions opts;
  opts.threshold = threshold;
  opts.ignore_location = true;
  BitapSearcher searcher(query.data(), query.size(), opts);

  std::unordered_map<uint32_t, std::vector<FieldMatchScore>> per_doc;

  for (size_t fi = 0; fi < snap.field_count(); ++fi) {
    const uint32_t off = snap.field_offsets[fi];
    const uint32_t len = snap.field_lengths[fi];
    const uint8_t* field = snap.blob.data() + off;
    const uint32_t doc_idx = snap.doc_indices[fi];

    const BitapResult result = searcher.search_in(field, len);
    if (!result.is_match) {
      continue;
    }

    per_doc[doc_idx].push_back(
        {result.score, snap.field_weights[fi], snap.field_norms[fi]});
  }

  std::vector<Hit> hits;
  hits.reserve(per_doc.size());
  for (const auto& [doc_idx, matches] : per_doc) {
    hits.push_back({doc_idx, fuse_compute_score(matches)});
  }

  std::sort(hits.begin(), hits.end(),
            [](const Hit& a, const Hit& b) { return a.score < b.score; });

  if (limit > 0 && hits.size() > limit) {
    hits.resize(limit);
  }

  return hits;
}

}  // namespace poc
