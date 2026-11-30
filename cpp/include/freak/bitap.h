#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace freak {

struct BitapOptions {
  std::uint32_t location = 0;
  double threshold = 0.6;
  std::uint32_t distance = 100;
  bool ignore_location = false;
  bool find_all_matches = false;
  // Values below 1 are treated as 1.
  std::uint32_t min_match_char_length = 1;
  bool include_matches = false;
};

// Inclusive range of code units in the normalized text, like fuse `indices`.
struct MatchRange {
  std::uint32_t start = 0;
  std::uint32_t end = 0;

  friend bool operator==(const MatchRange&, const MatchRange&) = default;
};

struct BitapResult {
  bool is_match = false;
  double score = 1.0;
  // Views `BitapScratch::indices`; valid until the next `search_in` with the same scratch.
  std::span<const MatchRange> indices;
};

struct BitapScratch {
  std::vector<std::uint32_t> last_bit_arr;
  std::vector<std::uint32_t> bit_arr;
  std::vector<std::uint8_t> match_mask;
  std::vector<MatchRange> indices;
};

class BitapSearcher {
 public:
  BitapSearcher() = default;
  BitapSearcher(std::u16string pattern, BitapOptions options = {});

  void reset(std::u16string_view pattern, BitapOptions options = {});
  void set_include_matches(bool include_matches) noexcept {
    options_.include_matches = include_matches;
  }
  bool is_valid() const noexcept { return !chunks_.empty(); }

  BitapResult search_in(std::u16string_view text, BitapScratch& scratch) const;

 private:
  struct UnitMask {
    char16_t unit = 0;
    std::uint32_t mask = 0;
  };

  // Patterns longer than 32 units are split like fuse: 32-unit chunks, the last one
  // covering the final 32 units and overlapping its predecessor.
  struct Chunk {
    std::size_t start = 0;
    std::size_t length = 0;
    std::array<std::uint32_t, 256> latin_mask{};
    std::array<UnitMask, 32> high_mask{};
    std::uint8_t high_mask_count = 0;
  };

  struct ChunkResult {
    bool is_match = false;
    double score = 1.0;
  };

  static std::uint32_t char_match_mask(const Chunk& chunk, char16_t unit) noexcept;
  double calculate_score(
      std::uint32_t errors,
      std::uint32_t pattern_len,
      std::uint32_t current_location,
      std::uint32_t expected_location) const noexcept;
  std::int32_t index_of(std::u16string_view text, std::u16string_view needle, std::size_t from) const;
  void build_chunks(BitapOptions options);
  void add_chunk(std::size_t start, std::size_t length);
  ChunkResult search_chunk(const Chunk& chunk, std::u16string_view text, BitapScratch& scratch) const;

  std::u16string pattern_;
  BitapOptions options_{};
  std::vector<Chunk> chunks_;
};

}  // namespace freak
