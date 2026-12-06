#include <freak/bitap.h>

#include <algorithm>
#include <cmath>
#include <limits>

namespace freak {
namespace {

constexpr std::size_t kChunkLen = 32;
// Keeps `pattern_len + text_len` and `finish + 2` within int32 range.
constexpr std::size_t kMaxTextLen = static_cast<std::size_t>(std::numeric_limits<std::int32_t>::max() / 2);

// The right edge can exceed INT32_MAX before it is clamped to the field.
constexpr std::uint32_t right_edge(std::uint32_t location, std::int32_t radius) noexcept {
  return location + static_cast<std::uint32_t>(radius);
}
static_assert(right_edge(kMaxTextLen, kMaxTextLen + kChunkLen) == 2147483678u);

void convert_mask_to_indices(
    const std::vector<std::uint8_t>& mask, std::size_t min_len, std::vector<MatchRange>& out) {
  std::size_t start = 0;
  bool open = false;
  for (std::size_t i = 0; i < mask.size(); ++i) {
    if (mask[i] != 0u && !open) {
      start = i;
      open = true;
    } else if (mask[i] == 0u && open) {
      if (i - start >= min_len) {
        out.push_back({static_cast<std::uint32_t>(start), static_cast<std::uint32_t>(i - 1u)});
      }
      open = false;
    }
  }
  if (open && mask.size() - start >= min_len) {
    out.push_back({static_cast<std::uint32_t>(start), static_cast<std::uint32_t>(mask.size() - 1u)});
  }
}

void merge_indices(std::vector<MatchRange>& indices) {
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

}  // namespace

BitapSearcher::BitapSearcher(std::u16string pattern, BitapOptions options)
    : pattern_(std::move(pattern)) {
  build_chunks(options);
}

void BitapSearcher::reset(std::u16string_view pattern, BitapOptions options) {
  pattern_.assign(pattern.data(), pattern.size());
  build_chunks(options);
}

void BitapSearcher::build_chunks(BitapOptions options) {
  options_ = options;
  // fuse accepts 0 and reports `[[0, -1]]` for an empty field, which `MatchRange` cannot hold.
  options_.min_match_char_length = std::max(1u, options_.min_match_char_length);
  chunks_.clear();
  const std::size_t len = pattern_.size();
  if (len == 0u || len > kMaxTextLen) return;
  if (len <= kChunkLen) {
    add_chunk(0, len);
    return;
  }

  const std::size_t remainder = len % kChunkLen;
  chunks_.reserve((len / kChunkLen) + (remainder != 0u ? 1u : 0u));
  for (std::size_t start = 0; start < len - remainder; start += kChunkLen) add_chunk(start, kChunkLen);
  if (remainder != 0u) add_chunk(len - kChunkLen, kChunkLen);
}

void BitapSearcher::add_chunk(std::size_t start, std::size_t length) {
  Chunk& chunk = chunks_.emplace_back();
  chunk.start = start;
  chunk.length = length;
  for (std::size_t i = 0; i < length; ++i) {
    const char16_t unit = pattern_[start + i];
    const std::uint32_t bit = 1u << static_cast<std::uint32_t>(length - i - 1u);
    if (unit < 256u) {
      chunk.latin_mask[unit] |= bit;
      continue;
    }

    bool merged = false;
    for (std::uint8_t j = 0; j < chunk.high_mask_count; ++j) {
      if (chunk.high_mask[j].unit == unit) {
        chunk.high_mask[j].mask |= bit;
        merged = true;
        break;
      }
    }
    if (!merged && chunk.high_mask_count < chunk.high_mask.size()) {
      chunk.high_mask[chunk.high_mask_count++] = UnitMask{unit, bit};
    }
  }
}

std::uint32_t BitapSearcher::char_match_mask(const Chunk& chunk, char16_t unit) noexcept {
  if (unit < 256u) return chunk.latin_mask[unit];
  for (std::uint8_t i = 0; i < chunk.high_mask_count; ++i) {
    if (chunk.high_mask[i].unit == unit) return chunk.high_mask[i].mask;
  }
  return 0u;
}

double BitapSearcher::calculate_score(
    std::uint32_t errors,
    std::uint32_t pattern_len,
    std::uint32_t current_location,
    std::uint32_t expected_location) const noexcept {
  const double accuracy = static_cast<double>(errors) / static_cast<double>(pattern_len);
  if (options_.ignore_location) return accuracy;

  const std::uint32_t proximity = (expected_location > current_location)
                                      ? (expected_location - current_location)
                                      : (current_location - expected_location);
  if (options_.distance == 0u) return proximity == 0u ? accuracy : 1.0;
  return accuracy + (static_cast<double>(proximity) / static_cast<double>(options_.distance));
}

std::int32_t BitapSearcher::index_of(
    std::u16string_view text, std::u16string_view needle, std::size_t from) const {
  if (needle.empty()) return 0;
  if (from >= text.size() || needle.size() > text.size()) return -1;
  for (std::size_t i = from; i + needle.size() <= text.size(); ++i) {
    if (text.compare(i, needle.size(), needle) == 0) return static_cast<std::int32_t>(i);
  }
  return -1;
}

BitapResult BitapSearcher::search_in(std::u16string_view text, BitapScratch& scratch) const {
  BitapResult result{};
  scratch.indices.clear();

  if (text == std::u16string_view(pattern_)) {
    if (text.empty() || text.size() < options_.min_match_char_length) return result;
    result.is_match = true;
    result.score = 0.0;
    if (options_.include_matches) {
      scratch.indices.push_back({0u, static_cast<std::uint32_t>(text.size() - 1u)});
      result.indices = scratch.indices;
    }
    return result;
  }

  if (text.size() > kMaxTextLen) return result;

  // fuse averages over every chunk, so a missed chunk still adds its last computed score.
  bool has_matches = false;
  double total_score = 0.0;
  for (const Chunk& chunk : chunks_) {
    const ChunkResult chunk_result = search_chunk(chunk, text, scratch);
    has_matches = has_matches || chunk_result.is_match;
    total_score += chunk_result.score;
  }
  if (!has_matches) return result;

  result.is_match = true;
  result.score = total_score / static_cast<double>(chunks_.size());
  if (options_.include_matches) {
    merge_indices(scratch.indices);
    result.indices = scratch.indices;
  }
  return result;
}

BitapSearcher::ChunkResult BitapSearcher::search_chunk(
    const Chunk& chunk, std::u16string_view text, BitapScratch& scratch) const {
  const bool compute_matches = options_.min_match_char_length > 1u || options_.include_matches;
  if (compute_matches) scratch.match_mask.assign(text.size(), 0u);

  const std::u16string_view needle = std::u16string_view(pattern_).substr(chunk.start, chunk.length);
  const std::uint32_t pattern_len_u32 = static_cast<std::uint32_t>(chunk.length);
  const std::int32_t pattern_len = static_cast<std::int32_t>(chunk.length);
  const std::int32_t text_len = static_cast<std::int32_t>(text.size());
  const std::int32_t expected_location = static_cast<std::int32_t>(std::min<std::uint64_t>(
      std::uint64_t{options_.location} + chunk.start, static_cast<std::uint64_t>(text_len)));
  const std::uint32_t expected_location_u32 = static_cast<std::uint32_t>(expected_location);

  double current_threshold = options_.threshold;
  std::int32_t best_location = expected_location;

  std::int32_t index = 0;
  while ((index = index_of(text, needle, static_cast<std::size_t>(best_location))) > -1) {
    const double score =
        calculate_score(0u, pattern_len_u32, static_cast<std::uint32_t>(index), expected_location_u32);
    current_threshold = std::min(current_threshold, score);
    best_location = index + pattern_len;
    if (compute_matches) {
      std::fill_n(scratch.match_mask.begin() + index, pattern_len, std::uint8_t{1});
    }
  }

  std::int32_t final_location = -1;
  std::int32_t best_errors = 0;
  double final_score = 1.0;
  std::int32_t bin_max = pattern_len + text_len;
  const std::uint32_t match_mask = 1u << static_cast<std::uint32_t>(pattern_len - 1);

  scratch.last_bit_arr.clear();
  scratch.bit_arr.clear();

  for (std::int32_t errors = 0; errors < pattern_len; ++errors) {
    std::int32_t bin_min = 0;
    std::int32_t bin_mid = bin_max;
    while (bin_min < bin_mid) {
      if (calculate_score(
              static_cast<std::uint32_t>(errors),
              pattern_len_u32,
              right_edge(expected_location_u32, bin_mid),
              expected_location_u32) <=
          current_threshold) {
        bin_min = bin_mid;
      } else {
        bin_max = bin_mid;
      }
      bin_mid = static_cast<std::int32_t>(std::floor((static_cast<double>(bin_max - bin_min) / 2.0) + bin_min));
    }
    bin_max = bin_mid;

    std::int32_t start = std::max(1, expected_location - bin_mid + 1);
    const auto window_end = std::min(right_edge(expected_location_u32, bin_mid), static_cast<std::uint32_t>(text_len));
    const std::int32_t finish = options_.find_all_matches ? text_len : static_cast<std::int32_t>(window_end) + pattern_len;

    const std::size_t needed = static_cast<std::size_t>(finish + 2);
    if (scratch.bit_arr.capacity() < needed) scratch.bit_arr.reserve(needed);
    scratch.bit_arr.assign(needed, 0u);
    scratch.bit_arr[static_cast<std::size_t>(finish + 1)] = (1u << static_cast<std::uint32_t>(errors)) - 1u;

    for (std::int32_t j = finish; j >= start; --j) {
      const std::int32_t current_location = j - 1;
      const std::uint32_t char_match =
          (current_location >= 0 && current_location < text_len)
              ? char_match_mask(chunk, text[static_cast<std::size_t>(current_location)])
              : 0u;

      std::uint32_t bits = ((scratch.bit_arr[static_cast<std::size_t>(j + 1)] << 1) | 1u) & char_match;
      if (errors > 0) {
        bits |= ((scratch.last_bit_arr[static_cast<std::size_t>(j + 1)] |
                  scratch.last_bit_arr[static_cast<std::size_t>(j)])
                 << 1) |
                1u | scratch.last_bit_arr[static_cast<std::size_t>(j + 1)];
      }
      scratch.bit_arr[static_cast<std::size_t>(j)] = bits;

      if ((bits & match_mask) != 0u) {
        final_score = calculate_score(
            static_cast<std::uint32_t>(errors),
            pattern_len_u32,
            static_cast<std::uint32_t>(current_location),
            expected_location_u32);
        if (final_score <= current_threshold) {
          current_threshold = final_score;
          final_location = current_location;
          best_errors = errors;
          if (final_location <= expected_location) break;
          start = std::max(1, 2 * expected_location - final_location);
        }
      }
    }

    if (calculate_score(
            static_cast<std::uint32_t>(errors + 1),
            pattern_len_u32,
            static_cast<std::uint32_t>(expected_location),
            expected_location_u32) >
        current_threshold) {
      break;
    }
    scratch.last_bit_arr.swap(scratch.bit_arr);
  }

  const ChunkResult miss{false, std::max(0.001, final_score)};
  if (final_location < 0) return miss;

  if (compute_matches) {
    const std::int32_t match_end = std::min(text_len - 1, final_location + pattern_len - 1 + best_errors);
    for (std::int32_t k = final_location; k <= match_end; ++k) {
      if (char_match_mask(chunk, text[static_cast<std::size_t>(k)]) != 0u) {
        scratch.match_mask[static_cast<std::size_t>(k)] = 1u;
      }
    }
    const std::size_t first_range = scratch.indices.size();
    convert_mask_to_indices(scratch.match_mask, options_.min_match_char_length, scratch.indices);
    // fuse drops a match whose ranges are all shorter than `minMatchCharLength`.
    if (scratch.indices.size() == first_range) return miss;
    if (!options_.include_matches) scratch.indices.resize(first_range);
  }

  return {true, std::max(0.001, final_score)};
}

}  // namespace freak
