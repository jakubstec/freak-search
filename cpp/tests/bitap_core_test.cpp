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

TEST_CASE("bitap core narrows the scan window after a better match like fuse") {
  freak::BitapOptions options;
  options.location = 2;
  options.distance = 10;
  const freak::BitapSearcher searcher(u"a", options);
  freak::BitapScratch scratch;

  const auto actual = searcher.search_in(u"abba", scratch);
  CHECK(actual.is_match);
  CHECK(actual.score == doctest::Approx(0.2).epsilon(1e-12));
}

TEST_CASE("bitap core clamps a location beyond int32 range to the text length") {
  freak::BitapOptions options;
  options.location = 3000000000u;
  options.distance = 10;
  const freak::BitapSearcher searcher(u"ab", options);
  freak::BitapScratch scratch;

  const auto actual = searcher.search_in(u"xxxxab", scratch);
  CHECK(actual.is_match);
  CHECK(actual.score == doctest::Approx(0.2).epsilon(1e-12));
}

TEST_CASE("bitap core defaults match fuse defaults") {
  const freak::BitapSearcher searcher(u"ab");
  freak::BitapScratch scratch;

  const auto actual = searcher.search_in(std::u16string(200, u'x') + u"ab", scratch);
  CHECK_FALSE(actual.is_match);
  CHECK(actual.score == 1.0);
}
