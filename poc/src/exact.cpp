#include "exact.hpp"

#include <algorithm>
#include <cstring>

namespace poc {

bool bytes_contains(const uint8_t* hay, size_t hay_len, const uint8_t* needle,
                    size_t needle_len) {
  if (needle_len == 0) {
    return true;
  }
  if (needle_len > hay_len) {
    return false;
  }
  for (size_t i = 0; i <= hay_len - needle_len; ++i) {
    if (std::memcmp(hay + i, needle, needle_len) == 0) {
      return true;
    }
  }
  return false;
}

bool bytes_prefix(const uint8_t* hay, size_t hay_len, const uint8_t* needle,
                  size_t needle_len) {
  if (needle_len > hay_len) {
    return false;
  }
  return std::memcmp(hay, needle, needle_len) == 0;
}

std::vector<Hit> exact_search(const Snapshot& snap, const std::vector<uint8_t>& query,
                              bool prefix_only, uint32_t limit) {
  std::vector<Hit> hits;
  if (query.empty()) {
    return hits;
  }

  const uint8_t* q = query.data();
  const size_t q_len = query.size();

  for (size_t fi = 0; fi < snap.field_count(); ++fi) {
    const uint32_t off = snap.field_offsets[fi];
    const uint32_t len = snap.field_lengths[fi];
    const uint8_t* field = snap.blob.data() + off;

    const bool match =
        prefix_only ? bytes_prefix(field, len, q, q_len) : bytes_contains(field, len, q, q_len);

    if (!match) {
      continue;
    }

    const uint32_t doc_idx = snap.doc_indices[fi];
  // Best score wins per doc — exact match score 0.
    auto it = std::find_if(hits.begin(), hits.end(),
                           [doc_idx](const Hit& h) { return h.doc_index == doc_idx; });
    if (it == hits.end()) {
      hits.push_back({doc_idx, 0.0f});
      if (hits.size() >= limit && limit > 0) {
        break;
      }
    }
  }

  return hits;
}

}  // namespace poc
