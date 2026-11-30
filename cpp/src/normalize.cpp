#include <freak/normalize.h>

#include <cmath>
#include <limits>
#include <stdexcept>

#include "normalize_tables.h"

namespace freak {
namespace {

constexpr const detail::FoldTable& select_fold_table(NormalizeOptions options) noexcept {
  const std::size_t idx =
      (options.is_case_sensitive ? 2u : 0u) | (options.ignore_diacritics ? 0u : 1u);
  return detail::kFoldTables[idx];
}

constexpr bool is_fuse_word_separator(char32_t cp) noexcept {
  return (cp >= 9u && cp <= 13u) || cp == 32u || cp == 160u;
}

constexpr bool is_js_trim_whitespace(char32_t cp) noexcept {
  return (cp >= 0x09u && cp <= 0x0Du) || cp == 0x20u || cp == 0xA0u || cp == 0x1680u ||
         (cp >= 0x2000u && cp <= 0x200Au) || cp == 0x2028u || cp == 0x2029u || cp == 0x202Fu ||
         cp == 0x205Fu || cp == 0x3000u || cp == 0xFEFFu;
}

struct CountingUnits {
  std::size_t size = 0;
  void push_back(char16_t) noexcept { ++size; }
};

template <bool kTrackMap, bool kReset = true, typename UnitContainer>
NormalizeStats normalize_impl(
    std::string_view utf8,
    NormalizeOptions options,
    UnitContainer& out_units,
    std::vector<std::uint32_t>* out_index_map) {
  if (utf8.size() > std::numeric_limits<std::uint32_t>::max()) {
    throw std::length_error("UTF-8 input length exceeds uint32_t range");
  }
  if constexpr (kReset) {
    out_units.clear();
    if (out_units.capacity() < utf8.size()) out_units.reserve(utf8.size());
    if constexpr (kTrackMap) {
      out_index_map->clear();
      if (out_index_map->capacity() < utf8.size()) out_index_map->reserve(utf8.size());
    }
  }

  const detail::FoldTable& table = select_fold_table(options);
  std::size_t offset = 0;
  std::uint32_t src_utf16_index = 0;
  bool is_identity = true;

  auto emit_folded = [&](const detail::FoldEntry& entry) {
    if (entry.len != 1u) is_identity = false;
    for (std::uint8_t i = 0; i < entry.len; ++i) {
      out_units.push_back(entry.units[i]);
      if constexpr (kTrackMap) out_index_map->push_back(src_utf16_index);
    }
    src_utf16_index += 1u;
  };

  while (offset < utf8.size()) {
    const char32_t cp = decode_utf8_code_point(utf8, offset);
    if (cp <= 0x017Fu) {
      emit_folded(table.latin[static_cast<std::size_t>(cp)]);
    } else if (cp >= 0x0300u && cp <= 0x036Fu) {
      emit_folded(table.combining[static_cast<std::size_t>(cp - 0x0300u)]);
    } else if (cp <= 0xFFFFu) {
      out_units.push_back(static_cast<char16_t>(cp));
      if constexpr (kTrackMap) out_index_map->push_back(src_utf16_index);
      src_utf16_index += 1u;
    } else {
      const std::uint32_t supp = static_cast<std::uint32_t>(cp) - 0x10000u;
      out_units.push_back(static_cast<char16_t>(0xD800u + (supp >> 10)));
      out_units.push_back(static_cast<char16_t>(0xDC00u + (supp & 0x3FFu)));
      if constexpr (kTrackMap) {
        out_index_map->push_back(src_utf16_index);
        out_index_map->push_back(src_utf16_index + 1u);
      }
      src_utf16_index += 2u;
    }
  }
  return NormalizeStats{src_utf16_index, is_identity};
}

}  // namespace

char32_t decode_utf8_code_point(std::string_view utf8, std::size_t& offset) noexcept {
  const std::size_t size = utf8.size();
  if (offset >= size) return kReplacementChar;

  auto has_cont = [&](std::size_t rel, std::uint8_t lo = 0x80u, std::uint8_t hi = 0xBFu) noexcept {
    if (offset + rel >= size) return false;
    const auto b = static_cast<std::uint8_t>(utf8[offset + rel]);
    return b >= lo && b <= hi;
  };
  auto cont_bits = [&](std::size_t rel) noexcept -> char32_t {
    return static_cast<char32_t>(static_cast<std::uint8_t>(utf8[offset + rel]) & 0x3Fu);
  };

  const auto b0 = static_cast<std::uint8_t>(utf8[offset]);
  if (b0 < 0x80u) {
    ++offset;
    return static_cast<char32_t>(b0);
  }
  if (b0 >= 0xC2u && b0 <= 0xDFu) {
    if (!has_cont(1)) { ++offset; return kReplacementChar; }
    const char32_t cp = (static_cast<char32_t>(b0 & 0x1Fu) << 6) | cont_bits(1);
    offset += 2;
    return cp;
  }
  if (b0 >= 0xE0u && b0 <= 0xEFu) {
    const std::uint8_t lo1 = (b0 == 0xE0u) ? 0xA0u : 0x80u;
    const std::uint8_t hi1 = (b0 == 0xEDu) ? 0x9Fu : 0xBFu;
    if (!has_cont(1, lo1, hi1)) { ++offset; return kReplacementChar; }
    if (!has_cont(2)) { offset += 2; return kReplacementChar; }
    const char32_t cp =
        (static_cast<char32_t>(b0 & 0x0Fu) << 12) | (cont_bits(1) << 6) | cont_bits(2);
    offset += 3;
    return cp;
  }
  if (b0 >= 0xF0u && b0 <= 0xF4u) {
    const std::uint8_t lo1 = (b0 == 0xF0u) ? 0x90u : 0x80u;
    const std::uint8_t hi1 = (b0 == 0xF4u) ? 0x8Fu : 0xBFu;
    if (!has_cont(1, lo1, hi1)) { ++offset; return kReplacementChar; }
    if (!has_cont(2)) { offset += 2; return kReplacementChar; }
    if (!has_cont(3)) { offset += 3; return kReplacementChar; }
    const char32_t cp = (static_cast<char32_t>(b0 & 0x07u) << 18) | (cont_bits(1) << 12) |
                        (cont_bits(2) << 6) | cont_bits(3);
    offset += 4;
    return cp;
  }
  ++offset;
  return kReplacementChar;
}

void normalize_utf8_into(
    std::string_view utf8, NormalizeOptions options, std::vector<char16_t>& out_units) {
  (void)normalize_impl<false>(utf8, options, out_units, nullptr);
}

NormalizeStats normalize_utf8_with_map_into(
    std::string_view utf8,
    NormalizeOptions options,
    std::vector<char16_t>& out_units,
    std::vector<std::uint32_t>& out_index_map) {
  return normalize_impl<true>(utf8, options, out_units, &out_index_map);
}

NormalizedMeasure measure_normalized_utf8(
    std::string_view utf8, NormalizeOptions options) {
  CountingUnits counter;
  const NormalizeStats stats = normalize_impl<false, false>(utf8, options, counter, nullptr);
  return NormalizedMeasure{counter.size, stats.source_utf16_length, stats.is_identity_map};
}

NormalizeStats append_normalized_utf8(
    std::string_view utf8,
    NormalizeOptions options,
    std::vector<char16_t>& out_units,
    std::vector<std::uint32_t>* out_index_map) {
  return out_index_map != nullptr ? normalize_impl<true, false>(utf8, options, out_units, out_index_map)
                                  : normalize_impl<false, false>(utf8, options, out_units, nullptr);
}

std::u16string normalize_utf8(std::string_view utf8, NormalizeOptions options) {
  std::u16string out;
  (void)normalize_impl<false>(utf8, options, out, nullptr);
  return out;
}

NormalizedField normalize_utf8_with_map(std::string_view utf8, NormalizeOptions options) {
  NormalizedField result;
  const auto stats = normalize_impl<true>(utf8, options, result.text, &result.index_map);
  result.source_utf16_length = stats.source_utf16_length;
  result.is_identity_map = stats.is_identity_map;
  return result;
}

double compute_field_norm(std::string_view original_utf8) noexcept {
  std::size_t word_count = 0;
  bool in_word = false;
  std::size_t offset = 0;
  while (offset < original_utf8.size()) {
    if (!is_fuse_word_separator(decode_utf8_code_point(original_utf8, offset))) {
      if (!in_word) {
        ++word_count;
        in_word = true;
      }
    } else {
      in_word = false;
    }
  }
  if (word_count == 0) word_count = 1;
  return std::round(1000.0 / std::sqrt(static_cast<double>(word_count))) / 1000.0;
}

// Matches fuse `isBlank(value)` (`!value.trim().length`).
bool is_blank_utf8(std::string_view utf8) noexcept {
  for (std::size_t offset = 0; offset < utf8.size();) {
    if (!is_js_trim_whitespace(decode_utf8_code_point(utf8, offset))) return false;
  }
  return true;
}

}  // namespace freak
