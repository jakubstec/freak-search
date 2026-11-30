#include <doctest/doctest.h>
#include <nlohmann/json.hpp>

#include <freak/normalize.h>

#include <fstream>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace {

nlohmann::json load_normalize_fixture() {
  std::ifstream file(std::string(FREAK_FIXTURES_DIR) + "/normalize.json", std::ios::binary);
  REQUIRE(file.good());
  return nlohmann::json::parse(file);
}

std::u16string json_utf16_units(const nlohmann::json& arr) {
  std::u16string out;
  out.reserve(arr.size());
  for (const auto& item : arr) out.push_back(static_cast<char16_t>(item.get<std::uint16_t>()));
  return out;
}

std::u16string normalize_tight_buffer(std::string_view bytes, freak::NormalizeOptions opts = {}) {
  std::vector<char> tight(bytes.begin(), bytes.end());
  const std::string_view view(tight.data(), tight.size());
  (void)freak::compute_field_norm(view);
  return freak::normalize_utf8(view, opts);
}

void check_mapped(
    std::string_view utf8,
    freak::NormalizeOptions opts,
    std::u16string_view expected_text,
    const std::vector<std::uint32_t>& expected_map,
    std::uint32_t expected_src_len,
    bool expected_identity) {
  const auto res = freak::normalize_utf8_with_map(utf8, opts);
  CHECK(res.text == expected_text);
  CHECK(res.index_map == expected_map);
  CHECK(res.source_utf16_length == expected_src_len);
  CHECK(res.is_identity_map == expected_identity);
}

}  // namespace

TEST_CASE("normalize matches every code point in normalize.json across all 4 option modes") {
  const auto root = load_normalize_fixture();
  const auto& combinations = root.at("combinations");
  REQUIRE(combinations.size() == 4);

  std::vector<char16_t> scratch_units;
  for (const auto& combo : combinations) {
    const auto& opt_obj = combo.at("options");
    const freak::NormalizeOptions opts{
        opt_obj.at("isCaseSensitive").get<bool>(),
        opt_obj.at("ignoreDiacritics").get<bool>(),
    };
    const auto& code_points = combo.at("codePoints");
    REQUIRE(code_points.size() == 0x0180 + 0x0070);

    for (const auto& entry : code_points) {
      INFO("hex=" << entry.at("hex").get_ref<const std::string&>()
                  << " case=" << opts.is_case_sensitive
                  << " diacritics=" << opts.ignore_diacritics);
      const auto& input = entry.at("input").get_ref<const std::string&>();
      const std::u16string expected = json_utf16_units(entry.at("utf16"));

      freak::normalize_utf8_into(input, opts, scratch_units);
      CHECK(std::u16string(scratch_units.begin(), scratch_units.end()) == expected);
      check_mapped(
          input, opts, expected, std::vector<std::uint32_t>(expected.size(), 0u), 1u,
          expected.size() == 1u);
    }
  }
}

TEST_CASE("normalize and field norm match all multi-character strings in normalize.json") {
  const auto root = load_normalize_fixture();
  const auto& strings = root.at("strings");
  REQUIRE(strings.size() == 16);

  for (const auto& item : strings) {
    const auto& input = item.at("input").get_ref<const std::string&>();
    const std::size_t expected_src_len = item.at("inputUtf16").size();
    INFO("id=" << item.at("id").get_ref<const std::string&>());

    CHECK(freak::compute_field_norm(input) ==
          doctest::Approx(item.at("fieldNorm").get<double>()).epsilon(1e-12));

    for (const auto& res : item.at("results")) {
      const freak::NormalizeOptions opts{
          res.at("isCaseSensitive").get<bool>(),
          res.at("ignoreDiacritics").get<bool>(),
      };
      const auto mapped = freak::normalize_utf8_with_map(input, opts);
      const auto measured = freak::measure_normalized_utf8(input, opts);
      CHECK(mapped.text == json_utf16_units(res.at("utf16")));
      CHECK(mapped.source_utf16_length == expected_src_len);
      CHECK(measured.normalized_length == mapped.text.size());
      CHECK(measured.source_utf16_length == mapped.source_utf16_length);
      CHECK(measured.is_identity_map == mapped.is_identity_map);
      REQUIRE(mapped.index_map.size() == mapped.text.size());

      bool manual_identity = (mapped.text.size() == mapped.source_utf16_length);
      for (std::size_t i = 0; i < mapped.index_map.size(); ++i) {
        CHECK(mapped.index_map[i] < mapped.source_utf16_length);
        if (i > 0) CHECK(mapped.index_map[i - 1] <= mapped.index_map[i]);
        if (mapped.index_map[i] != i) manual_identity = false;
      }
      CHECK(mapped.is_identity_map == manual_identity);
    }
  }
}

TEST_CASE("index map tracks expansions, contractions, length-preserving shifts, and surrogates") {
  check_mapped("Straße", {}, u"strasse", {0, 1, 2, 3, 4, 4, 5}, 6u, false);
  check_mapped(
      "Straße Müller", {}, u"strasse muller", {0, 1, 2, 3, 4, 4, 5, 6, 7, 8, 9, 10, 11, 12}, 13u,
      false);
  check_mapped(
      "Jose\xCC\x81 Garci\xCC\x81" "a", {}, u"jose garcia", {0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 12},
      13u, false);
  check_mapped(
      "Jose\xCC\x81 Straße", {}, u"jose strasse", {0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 10, 11}, 12u,
      false);
  check_mapped("jose\xCC\x81", {}, u"jose", {0, 1, 2, 3}, 5u, false);
  check_mapped("İstanbul", {false, false}, u"i\u0307stanbul", {0, 0, 1, 2, 3, 4, 5, 6, 7}, 8u, false);
  check_mapped(
      "Search 🔍 icon", {}, u"search 🔍 icon", {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13}, 14u,
      true);
}

TEST_CASE("truncated and ill-formed UTF-8 never reads past buffer end and emits U+FFFD") {
  const std::pair<std::string_view, std::u16string_view> cases[] = {
      {"", u""},
      {"\xC3", u"\uFFFD"},
      {"\xE2", u"\uFFFD"},
      {"\xE2\x82", u"\uFFFD"},
      {"\xF0", u"\uFFFD"},
      {"\xF0\x9F", u"\uFFFD"},
      {"\xF0\x9F\x94", u"\uFFFD"},
      {"\xE2\x82" "A", u"\uFFFDa"},
      {"\x80\xBF", u"\uFFFD\uFFFD"},
      {"\xC0\xAF", u"\uFFFD\uFFFD"},
      {"\xE0\x80\xAF", u"\uFFFD\uFFFD\uFFFD"},
      {"\xF0\x80\x80\x80", u"\uFFFD\uFFFD\uFFFD\uFFFD"},
      {"\xED\xA0\x80", u"\uFFFD\uFFFD\uFFFD"},
      {"\xF4\x90\x80\x80", u"\uFFFD\uFFFD\uFFFD\uFFFD"},
      {"\xFF", u"\uFFFD"},
  };
  for (const auto& [bad_utf8, expected] : cases) {
    CHECK(normalize_tight_buffer(bad_utf8) == expected);
  }
}

TEST_CASE("field norm counts tokens on original text and scratch buffers do not reallocate") {
  CHECK(freak::compute_field_norm("a \xCC\x81 b") == doctest::Approx(0.577).epsilon(1e-12));
  CHECK(freak::compute_field_norm("a\xE2\x80\x80" "b\xE3\x80\x80" "c") == doctest::Approx(1.0).epsilon(1e-12));
  CHECK(freak::compute_field_norm(std::string("a\0b", 3)) == doctest::Approx(1.0).epsilon(1e-12));

  std::string words_256(511, ' ');
  for (std::size_t i = 0; i < words_256.size(); i += 2) words_256[i] = 'x';
  CHECK(freak::compute_field_norm(words_256) == doctest::Approx(0.063).epsilon(1e-12));

  std::vector<char16_t> scratch;
  scratch.reserve(64);
  const char16_t* initial_ptr = scratch.data();
  const std::size_t initial_cap = scratch.capacity();
  for (int i = 0; i < 1000; ++i) freak::normalize_utf8_into("Straße José García", {}, scratch);
  CHECK(scratch.data() == initial_ptr);
  CHECK(scratch.capacity() == initial_cap);
  CHECK(std::u16string(scratch.begin(), scratch.end()) == u"strasse jose garcia");

  std::vector<char16_t> blob;
  std::vector<std::uint32_t> maps;
  blob.reserve(17);
  maps.reserve(7);
  const char16_t* initial_blob_ptr = blob.data();
  const std::uint32_t* initial_maps_ptr = maps.data();
  const auto s0 = freak::append_normalized_utf8("John Smith", {}, blob, nullptr);
  const auto s1 = freak::append_normalized_utf8("Stra\xC3\x9F" "e", {}, blob, &maps);
  CHECK(blob.data() == initial_blob_ptr);
  CHECK(maps.data() == initial_maps_ptr);
  CHECK(s0.source_utf16_length == 10u);
  CHECK(s0.is_identity_map);
  CHECK(s1.source_utf16_length == 6u);
  CHECK_FALSE(s1.is_identity_map);
  CHECK(std::u16string_view(blob.data(), blob.size()) == u"john smithstrasse");
  CHECK(maps == std::vector<std::uint32_t>{0, 1, 2, 3, 4, 4, 5});

  CHECK(freak::is_blank_utf8(""));
  CHECK(freak::is_blank_utf8(" \t\r\n\xC2\xA0\xE2\x80\x83\xE3\x80\x80\xEF\xBB\xBF"));
  CHECK_FALSE(freak::is_blank_utf8("\xCC\x81"));
  CHECK_FALSE(freak::is_blank_utf8("  a  "));
}
