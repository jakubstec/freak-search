#include <doctest/doctest.h>
#include <nlohmann/json.hpp>

#include <freak/bitap.h>
#include <freak/normalize.h>

#include <fstream>
#include <string>
#include <string_view>
#include <vector>

namespace {

nlohmann::json load_bitap_fixture() {
  std::ifstream file(std::string(FREAK_FIXTURES_DIR) + "/bitap.json", std::ios::binary);
  REQUIRE(file.good());
  return nlohmann::json::parse(file);
}

freak::BitapOptions options_from_fixture(const nlohmann::json& options) {
  freak::BitapOptions out;
  out.location = options.at("location").get<std::uint32_t>();
  out.threshold = options.at("threshold").get<double>();
  out.distance = options.at("distance").get<std::uint32_t>();
  out.ignore_location = options.at("ignoreLocation").get<bool>();
  out.find_all_matches = options.at("findAllMatches").get<bool>();
  return out;
}

freak::NormalizeOptions normalize_from_fixture(const nlohmann::json& options) {
  return {
      options.at("isCaseSensitive").get<bool>(),
      options.at("ignoreDiacritics").get<bool>(),
  };
}

bool include_core_case(const nlohmann::json& entry) {
  const std::string& id = entry.at("id").get_ref<const std::string&>();
  const auto& options = entry.at("options");
  return id.rfind("core_", 0) == 0 && !options.at("includeMatches").get<bool>();
}

}  // namespace

TEST_CASE("bitap core matches fuse fixture cases for <=32 pattern units without includeMatches") {
  const auto root = load_bitap_fixture();
  const auto& cases = root.at("cases");

  freak::BitapScratch scratch;
  for (const auto& entry : cases) {
    if (!include_core_case(entry)) continue;

    const auto normalize_options = normalize_from_fixture(entry.at("options"));
    const auto pattern = freak::normalize_utf8(entry.at("pattern").get<std::string>(), normalize_options);
    if (pattern.empty() || pattern.size() > 32u) continue;

    const auto text = freak::normalize_utf8(entry.at("text").get<std::string>(), normalize_options);
    const auto bitap_options = options_from_fixture(entry.at("options"));
    const auto expected = entry.at("expected");

    INFO("id=" << entry.at("id").get_ref<const std::string&>());
    const freak::BitapSearcher searcher(pattern, bitap_options);
    REQUIRE(searcher.is_valid());
    const auto actual = searcher.search_in(text, scratch);

    CHECK(actual.is_match == expected.at("isMatch").get<bool>());
    CHECK(actual.score == doctest::Approx(expected.at("score").get<double>()).epsilon(1e-12));
  }
}

TEST_CASE("bitap core keeps scratch capacity stable across repeated calls") {
  const auto pattern = freak::normalize_utf8("john sm");
  const auto text = freak::normalize_utf8("John Smith john sm");
  const freak::BitapSearcher searcher(pattern);
  REQUIRE(searcher.is_valid());

  freak::BitapScratch scratch;
  scratch.bit_arr.reserve(128);
  scratch.last_bit_arr.reserve(128);
  const std::uint32_t* bit_ptr = scratch.bit_arr.data();
  const std::uint32_t* last_ptr = scratch.last_bit_arr.data();

  for (int i = 0; i < 5000; ++i) {
    const auto res = searcher.search_in(text, scratch);
    CHECK(res.is_match);
  }

  CHECK(scratch.bit_arr.data() == bit_ptr);
  CHECK(scratch.last_bit_arr.data() == last_ptr);
}
