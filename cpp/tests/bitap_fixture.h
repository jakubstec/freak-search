#pragma once

#include <doctest/doctest.h>
#include <nlohmann/json.hpp>

#include <freak/bitap.h>
#include <freak/normalize.h>

#include <fstream>
#include <string>

namespace freak_test {

inline nlohmann::json load_bitap_fixture() {
  std::ifstream file(std::string(FREAK_FIXTURES_DIR) + "/bitap.json", std::ios::binary);
  REQUIRE(file.good());
  return nlohmann::json::parse(file);
}

inline freak::BitapOptions options_from_fixture(const nlohmann::json& options) {
  freak::BitapOptions out;
  out.location = options.at("location").get<std::uint32_t>();
  out.threshold = options.at("threshold").get<double>();
  out.distance = options.at("distance").get<std::uint32_t>();
  out.ignore_location = options.at("ignoreLocation").get<bool>();
  out.find_all_matches = options.at("findAllMatches").get<bool>();
  out.min_match_char_length = options.at("minMatchCharLength").get<std::uint32_t>();
  out.include_matches = options.at("includeMatches").get<bool>();
  return out;
}

inline freak::NormalizeOptions normalize_from_fixture(const nlohmann::json& options) {
  return {
      options.at("isCaseSensitive").get<bool>(),
      options.at("ignoreDiacritics").get<bool>(),
  };
}

}  // namespace freak_test
