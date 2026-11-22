#include "bitap_core.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <limits>

namespace poc {

namespace {

constexpr size_t kMaxChunk = 32;

int bytes_index_of(const uint8_t* text, size_t text_len, const uint8_t* pattern,
                   size_t pattern_len, size_t from) {
  if (pattern_len == 0) {
    return 0;
  }
  if (from >= text_len) {
    return -1;
  }
  for (size_t i = from; i + pattern_len <= text_len; ++i) {
    if (std::memcmp(text + i, pattern, pattern_len) == 0) {
      return static_cast<int>(i);
    }
  }
  return -1;
}

}  // namespace

void create_pattern_alphabet(const uint8_t* pattern, size_t pattern_len, PatternAlphabet& out) {
  out.fill(0);
  for (size_t i = 0; i < pattern_len; ++i) {
    out[pattern[i]] |= 1u << (pattern_len - i - 1);
  }
}

BitapResult bitap_search_chunk(const uint8_t* text, size_t text_len, const uint8_t* pattern,
                               size_t pattern_len, const PatternAlphabet& alphabet,
                               const BitapOptions& opts, int location_offset) {
  BitapResult result;
  if (pattern_len == 0) {
    result.is_match = true;
    result.score = 0.0f;
    return result;
  }
  if (pattern_len > kMaxChunk) {
    return result;
  }

  const int pattern_len_i = static_cast<int>(pattern_len);
  const int text_len_i = static_cast<int>(text_len);
  const int expected_location =
      std::max(0, std::min(opts.location + location_offset, text_len_i));

  float current_threshold = opts.threshold;
  int best_location = expected_location;

  const auto calc_score = [&](int errors, int current_location) -> float {
    const float accuracy = static_cast<float>(errors) / static_cast<float>(pattern_len);
    if (opts.ignore_location) {
      return accuracy;
    }
    const int proximity = std::abs(expected_location - current_location);
    if (opts.distance == 0) {
      return proximity ? 1.0f : accuracy;
    }
    return accuracy + static_cast<float>(proximity) / static_cast<float>(opts.distance);
  };

  int index = 0;
  while ((index = bytes_index_of(text, text_len, pattern, pattern_len,
                                 static_cast<size_t>(best_location))) > -1) {
    const float score = calc_score(0, index);
    current_threshold = std::min(score, current_threshold);
    best_location = index + pattern_len_i;
  }

  best_location = -1;
  std::vector<uint32_t> last_bit_arr;
  float final_score = 1.0f;
  int best_errors = 0;
  int bin_max = pattern_len_i + text_len_i;
  const uint32_t mask = pattern_len_i > 0 ? (1u << (pattern_len_i - 1)) : 0;

  for (int i = 0; i < pattern_len_i; ++i) {
    int bin_min = 0;
    int bin_mid = bin_max;
    while (bin_min < bin_mid) {
      if (calc_score(i, expected_location + bin_mid) <= current_threshold) {
        bin_min = bin_mid;
      } else {
        bin_max = bin_mid;
      }
      bin_mid = static_cast<int>(std::floor(static_cast<float>(bin_max - bin_min) / 2.0f + bin_min));
    }
    bin_max = bin_mid;

    const int start = std::max(1, expected_location - bin_mid + 1);
    const int finish =
        opts.find_all_matches ? text_len_i
                              : std::min(expected_location + bin_mid, text_len_i) + pattern_len_i;

    std::vector<uint32_t> bit_arr(static_cast<size_t>(finish + 2), 0);
    bit_arr[static_cast<size_t>(finish + 1)] = (1u << static_cast<unsigned>(i)) - 1u;

    for (int j = finish; j >= start; --j) {
      const int current_location = j - 1;
      const uint32_t char_match = alphabet[text[current_location]];
      bit_arr[static_cast<size_t>(j)] =
          ((bit_arr[static_cast<size_t>(j + 1)] << 1) | 1u) & char_match;
      if (i > 0) {
        bit_arr[static_cast<size_t>(j)] |=
            ((last_bit_arr[static_cast<size_t>(j + 1)] | last_bit_arr[static_cast<size_t>(j)]) << 1) |
             1u | last_bit_arr[static_cast<size_t>(j + 1)];
      }
      if (bit_arr[static_cast<size_t>(j)] & mask) {
        final_score = calc_score(i, current_location);
        if (final_score <= current_threshold) {
          current_threshold = final_score;
          best_location = current_location;
          best_errors = i;
          if (best_location <= expected_location) {
            break;
          }
        }
      }
    }

    if (calc_score(i + 1, expected_location) > current_threshold) {
      break;
    }
    last_bit_arr = std::move(bit_arr);
  }

  if (best_location >= 0) {
    result.is_match = true;
    result.score = std::max(0.001f, final_score);
    (void)best_errors;
  }

  return result;
}

BitapSearcher::BitapSearcher(const uint8_t* pattern, size_t pattern_len, BitapOptions opts)
    : opts_(opts) {
  if (pattern_len == 0) {
    return;
  }

  if (pattern_len <= kMaxChunk) {
    Chunk chunk;
    chunk.pattern.assign(pattern, pattern + pattern_len);
    chunk.start_index = 0;
    create_pattern_alphabet(chunk.pattern.data(), chunk.pattern.size(), chunk.alphabet);
    chunks_.push_back(std::move(chunk));
    return;
  }

  const size_t remainder = pattern_len % kMaxChunk;
  const size_t end = pattern_len - remainder;
  size_t i = 0;
  while (i < end) {
    Chunk chunk;
    chunk.pattern.assign(pattern + i, pattern + i + kMaxChunk);
    chunk.start_index = static_cast<int>(i);
    create_pattern_alphabet(chunk.pattern.data(), chunk.pattern.size(), chunk.alphabet);
    chunks_.push_back(std::move(chunk));
    i += kMaxChunk;
  }
  if (remainder > 0) {
    const size_t start_index = pattern_len - kMaxChunk;
    Chunk chunk;
    chunk.pattern.assign(pattern + start_index, pattern + pattern_len);
    chunk.start_index = static_cast<int>(start_index);
    create_pattern_alphabet(chunk.pattern.data(), chunk.pattern.size(), chunk.alphabet);
    chunks_.push_back(std::move(chunk));
  }
}

BitapResult BitapSearcher::search_in(const uint8_t* text, size_t text_len) const {
  if (chunks_.empty()) {
  return {true, 0.0f};
  }

  if (chunks_.size() == 1 && chunks_[0].pattern.size() == text_len &&
      std::memcmp(chunks_[0].pattern.data(), text, text_len) == 0) {
    if (static_cast<int>(text_len) < opts_.min_match_char_length) {
      return {false, 1.0f};
    }
    return {true, 0.0f};
  }

  bool has_matches = false;
  float total_score = 0.0f;

  for (const Chunk& chunk : chunks_) {
    const BitapResult chunk_result =
        bitap_search_chunk(text, text_len, chunk.pattern.data(), chunk.pattern.size(),
                           chunk.alphabet, opts_, chunk.start_index);
    if (chunk_result.is_match) {
      has_matches = true;
    }
    total_score += chunk_result.score;
  }

  if (!has_matches) {
    return {false, 1.0f};
  }

  return {true, std::max(0.001f, total_score / static_cast<float>(chunks_.size()))};
}

}  // namespace poc
