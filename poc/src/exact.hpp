#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

#include "snapshot.hpp"

namespace poc {

struct Hit {
  uint32_t doc_index = 0;
  float score = 0.0f;
};

bool bytes_contains(const uint8_t* hay, size_t hay_len, const uint8_t* needle,
                    size_t needle_len);

bool bytes_prefix(const uint8_t* hay, size_t hay_len, const uint8_t* needle,
                  size_t needle_len);

std::vector<Hit> exact_search(const Snapshot& snap, const std::vector<uint8_t>& query,
                              bool prefix_only, uint32_t limit);

}  // namespace poc
