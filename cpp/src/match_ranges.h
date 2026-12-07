#pragma once

#include <freak/bitap.h>

#include <algorithm>
#include <vector>

namespace freak::detail {

inline void sort_and_merge_ranges(std::vector<MatchRange>& indices) {
  if (indices.size() <= 1u) return;
  std::sort(indices.begin(), indices.end(), [](const MatchRange& a, const MatchRange& b) {
    return a.start != b.start ? a.start < b.start : a.end < b.end;
  });
  std::size_t last = 0;
  for (std::size_t i = 1; i < indices.size(); ++i) {
    if (indices[i].start <= indices[last].end + 1u) {
      indices[last].end = std::max(indices[last].end, indices[i].end);
    } else {
      indices[++last] = indices[i];
    }
  }
  indices.resize(last + 1u);
}

}  // namespace freak::detail
