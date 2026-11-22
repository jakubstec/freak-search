#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace poc {

struct BitapOptions {
  float threshold = 0.6f;
  int location = 0;
  int distance = 100;
  bool ignore_location = true;
  bool find_all_matches = false;
  bool include_matches = false;
  int min_match_char_length = 1;
};

struct BitapResult {
  bool is_match = false;
  float score = 1.0f;
};

using PatternAlphabet = std::array<uint32_t, 256>;

void create_pattern_alphabet(const uint8_t* pattern, size_t pattern_len, PatternAlphabet& out);

// Single chunk, pattern_len <= 32. Port of fuse.js search/bitap/search.ts.
BitapResult bitap_search_chunk(const uint8_t* text, size_t text_len, const uint8_t* pattern,
                               size_t pattern_len, const PatternAlphabet& alphabet,
                               const BitapOptions& opts, int location_offset = 0);

class BitapSearcher {
 public:
  BitapSearcher(const uint8_t* pattern, size_t pattern_len, BitapOptions opts);

  BitapResult search_in(const uint8_t* text, size_t text_len) const;

 private:
  struct Chunk {
    std::vector<uint8_t> pattern;
    PatternAlphabet alphabet;
    int start_index = 0;
  };

  BitapOptions opts_;
  std::vector<Chunk> chunks_;
};

}  // namespace poc
