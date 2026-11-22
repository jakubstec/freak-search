#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

#include "bitap_core.hpp"
#include "exact.hpp"
#include "snapshot.hpp"

namespace poc {

struct FieldMatchScore {
  float score = 1.0f;
  float weight = 1.0f;
  float norm = 1.0f;
};

float fuse_compute_score(const std::vector<FieldMatchScore>& matches);

BitapResult bitap_match_field(const uint8_t* text, size_t text_len, const uint8_t* pattern,
                              size_t pattern_len, float threshold);

std::vector<Hit> bitap_search(const Snapshot& snap, const std::vector<uint8_t>& query,
                              float threshold, uint32_t limit);

}  // namespace poc
