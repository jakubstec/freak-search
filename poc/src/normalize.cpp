#include "normalize.hpp"

#include <array>

namespace poc {

namespace {

// Latin-1 (0x80–0xFF) folding: strip common diacritics to ASCII base.
constexpr std::array<uint8_t, 256> kLatin1Fold = []() {
  std::array<uint8_t, 256> t{};
  for (int i = 0; i < 256; ++i) {
    t[i] = static_cast<uint8_t>(i);
  }
  // Uppercase ASCII
  for (int c = 'A'; c <= 'Z'; ++c) {
    t[c] = static_cast<uint8_t>(c - 'A' + 'a');
  }
  // Latin-1 letters with diacritics → ASCII
  t[0xC0] = 'a'; t[0xC1] = 'a'; t[0xC2] = 'a'; t[0xC3] = 'a';
  t[0xC4] = 'a'; t[0xC5] = 'a'; t[0xC6] = 'a';
  t[0xC8] = 'e'; t[0xC9] = 'e'; t[0xCA] = 'e'; t[0xCB] = 'e';
  t[0xCC] = 'i'; t[0xCD] = 'i'; t[0xCE] = 'i'; t[0xCF] = 'i';
  t[0xD0] = 'd'; t[0xD1] = 'n';
  t[0xD2] = 'o'; t[0xD3] = 'o'; t[0xD4] = 'o'; t[0xD5] = 'o';
  t[0xD6] = 'o'; t[0xD8] = 'o';
  t[0xD9] = 'u'; t[0xDA] = 'u'; t[0xDB] = 'u'; t[0xDC] = 'u';
  t[0xDD] = 'y';
  t[0xDE] = 't';
  t[0xDF] = 's';
  t[0xE0] = 'a'; t[0xE1] = 'a'; t[0xE2] = 'a'; t[0xE3] = 'a';
  t[0xE4] = 'a'; t[0xE5] = 'a'; t[0xE6] = 'a';
  t[0xE8] = 'e'; t[0xE9] = 'e'; t[0xEA] = 'e'; t[0xEB] = 'e';
  t[0xEC] = 'i'; t[0xED] = 'i'; t[0xEE] = 'i'; t[0xEF] = 'i';
  t[0xF0] = 'd'; t[0xF1] = 'n';
  t[0xF2] = 'o'; t[0xF3] = 'o'; t[0xF4] = 'o'; t[0xF5] = 'o';
  t[0xF6] = 'o'; t[0xF8] = 'o';
  t[0xF9] = 'u'; t[0xFA] = 'u'; t[0xFB] = 'u'; t[0xFC] = 'u';
  t[0xFD] = 'y'; t[0xFE] = 't'; t[0xFF] = 'y';
  return t;
}();

}  // namespace

uint8_t fold_byte(uint8_t b) {
  return kLatin1Fold[b];
}

void normalize_to_blob(const std::string& input, std::vector<uint8_t>& out) {
  out.clear();
  for (unsigned char raw : input) {
    out.push_back(fold_byte(raw));
  }
}

std::vector<uint8_t> normalize(const std::string& input) {
  std::vector<uint8_t> out;
  normalize_to_blob(input, out);
  return out;
}

}  // namespace poc
