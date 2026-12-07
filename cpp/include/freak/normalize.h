#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace freak {

inline constexpr char32_t kReplacementChar = 0xFFFDu;

struct NormalizeOptions {
  bool is_case_sensitive = false;
  bool ignore_diacritics = true;
};

struct NormalizeStats {
  std::uint32_t source_utf16_length = 0;
  bool is_identity_map = true;
};

struct NormalizedMeasure {
  std::size_t normalized_length = 0;
  std::uint32_t source_utf16_length = 0;
  bool is_identity_map = true;
};

struct NormalizedField {
  std::u16string text;
  std::vector<std::uint32_t> index_map;
  std::uint32_t source_utf16_length = 0;
  bool is_identity_map = true;
};

char32_t decode_utf8_code_point(std::string_view utf8, std::size_t& offset) noexcept;

void normalize_utf8_into(
    std::string_view utf8, NormalizeOptions options, std::vector<char16_t>& out_units);
NormalizeStats normalize_utf8_with_map_into(
    std::string_view utf8,
    NormalizeOptions options,
    std::vector<char16_t>& out_units,
    std::vector<std::uint32_t>& out_index_map);

NormalizedMeasure measure_normalized_utf8(
    std::string_view utf8, NormalizeOptions options = {});
NormalizeStats append_normalized_utf8(
    std::string_view utf8,
    NormalizeOptions options,
    std::vector<char16_t>& out_units,
    std::vector<std::uint32_t>* out_index_map = nullptr);

std::u16string normalize_utf8(std::string_view utf8, NormalizeOptions options = {});
NormalizedField normalize_utf8_with_map(std::string_view utf8, NormalizeOptions options = {});

double compute_field_norm(std::string_view original_utf8) noexcept;
bool is_js_whitespace(char32_t cp) noexcept;
bool is_blank_utf8(std::string_view utf8) noexcept;

}  // namespace freak
