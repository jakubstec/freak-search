#include <freak/bitap.h>

#include <algorithm>
#include <cmath>
#include <limits>

namespace freak {
namespace {

constexpr std::size_t kMaxPatternLen = 32;
// Keeps `pattern_len + text_len` and `finish + 2` within int32 range.
constexpr std::size_t kMaxTextLen = static_cast<std::size_t>(std::numeric_limits<std::int32_t>::max() / 2);

void convert_mask_to_indices(
    const std::vector<std::uint8_t>& mask, std::size_t min_len, std::vector<MatchRange>& out) {
  out.clear();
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

}  // namespace

BitapSearcher::BitapSearcher(std::u16string pattern, BitapOptions options)
    : pattern_(std::move(pattern)), options_(options) {
  // fuse accepts 0 and reports `[[0, -1]]` for an empty field, which `MatchRange` cannot hold.
  options_.min_match_char_length = std::max(1u, options_.min_match_char_length);
  if (pattern_.empty() || pattern_.size() > kMaxPatternLen) return;

  for (std::size_t i = 0; i < pattern_.size(); ++i) {
    const char16_t unit = pattern_[i];
    const std::uint32_t bit = 1u << static_cast<std::uint32_t>(pattern_.size() - i - 1u);
    if (unit < 256u) {
      latin_mask_[unit] |= bit;
      continue;
    }

    bool merged = false;
    for (std::uint8_t j = 0; j < high_mask_count_; ++j) {
      if (high_mask_[j].unit == unit) {
        high_mask_[j].mask |= bit;
        merged = true;
        break;
      }
    }
    if (!merged && high_mask_count_ < high_mask_.size()) {
      high_mask_[high_mask_count_++] = UnitMask{unit, bit};
    }
  }

  is_valid_ = true;
}

std::uint32_t BitapSearcher::char_match_mask(char16_t unit) const noexcept {
  if (unit < 256u) return latin_mask_[unit];
  for (std::uint8_t i = 0; i < high_mask_count_; ++i) {
    if (high_mask_[i].unit == unit) return high_mask_[i].mask;
  }
  return 0u;
}

double BitapSearcher::calculate_score(
    std::uint32_t errors, std::uint32_t current_location, std::uint32_t expected_location) const noexcept {
  const double accuracy = static_cast<double>(errors) / static_cast<double>(pattern_.size());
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

  if (!is_valid_) return result;

  if (text.size() > kMaxTextLen) return result;

  const bool compute_matches = options_.min_match_char_length > 1u || options_.include_matches;
  if (compute_matches) scratch.match_mask.assign(text.size(), 0u);

  const std::int32_t pattern_len = static_cast<std::int32_t>(pattern_.size());
  const std::int32_t text_len = static_cast<std::int32_t>(text.size());
  const std::int32_t expected_location =
      static_cast<std::int32_t>(std::min(options_.location, static_cast<std::uint32_t>(text_len)));
  const std::uint32_t expected_location_u32 = static_cast<std::uint32_t>(expected_location);

  double current_threshold = options_.threshold;
  std::int32_t best_location = expected_location;

  std::int32_t index = 0;
  while ((index = index_of(text, pattern_, static_cast<std::size_t>(best_location))) > -1) {
    const double score = calculate_score(0u, static_cast<std::uint32_t>(index), expected_location_u32);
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
              static_cast<std::uint32_t>(expected_location + bin_mid),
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
    const std::int32_t finish = options_.find_all_matches
                                    ? text_len
                                    : std::min(expected_location + bin_mid, text_len) + pattern_len;

    const std::size_t needed = static_cast<std::size_t>(finish + 2);
    if (scratch.bit_arr.capacity() < needed) scratch.bit_arr.reserve(needed);
    scratch.bit_arr.assign(needed, 0u);
    scratch.bit_arr[static_cast<std::size_t>(finish + 1)] = (1u << static_cast<std::uint32_t>(errors)) - 1u;

    for (std::int32_t j = finish; j >= start; --j) {
      const std::int32_t current_location = j - 1;
      const std::uint32_t char_match =
          (current_location >= 0 && current_location < text_len)
              ? char_match_mask(text[static_cast<std::size_t>(current_location)])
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
        final_score =
            calculate_score(
                static_cast<std::uint32_t>(errors),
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
            static_cast<std::uint32_t>(expected_location),
            expected_location_u32) >
        current_threshold) {
      break;
    }
    scratch.last_bit_arr.swap(scratch.bit_arr);
  }

  if (final_location < 0) return result;

  if (compute_matches) {
    const std::int32_t match_end = std::min(text_len - 1, final_location + pattern_len - 1 + best_errors);
    for (std::int32_t k = final_location; k <= match_end; ++k) {
      if (char_match_mask(text[static_cast<std::size_t>(k)]) != 0u) {
        scratch.match_mask[static_cast<std::size_t>(k)] = 1u;
      }
    }
    convert_mask_to_indices(scratch.match_mask, options_.min_match_char_length, scratch.indices);
    // fuse drops a match whose ranges are all shorter than `minMatchCharLength`.
    if (scratch.indices.empty()) return result;
    if (options_.include_matches) result.indices = scratch.indices;
  }

  result.is_match = true;
  result.score = std::max(0.001, final_score);
  return result;
}

}  // namespace freak
