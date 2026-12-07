#include "bridge_options.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <limits>
#include <optional>
#include <stdexcept>

TEST_CASE("JS search limit must be a non-negative integer that fits in size_t") {
  const auto absent = freaksearch::limit_from_js(std::nullopt);
  CHECK_FALSE(absent.has_value());

  const auto zero = freaksearch::limit_from_js(0.0);
  REQUIRE(zero.has_value());
  CHECK(*zero == 0u);

  const auto negative_zero = freaksearch::limit_from_js(-0.0);
  REQUIRE(negative_zero.has_value());
  CHECK(*negative_zero == 0u);

  const auto four = freaksearch::limit_from_js(4.0);
  REQUIRE(four.has_value());
  CHECK(*four == 4u);

  const double one_past_max = std::ldexp(1.0, std::numeric_limits<std::size_t>::digits);
  const double max_fit = std::nextafter(one_past_max, 0.0);
  const auto fitted = freaksearch::limit_from_js(max_fit);
  REQUIRE(fitted.has_value());
  CHECK(*fitted == static_cast<std::size_t>(max_fit));

  if constexpr (std::numeric_limits<std::size_t>::digits > 63) {
    const double two_63 = std::ldexp(1.0, 63);
    const auto high_bit = freaksearch::limit_from_js(two_63);
    REQUIRE(high_bit.has_value());
    CHECK(*high_bit == (std::size_t{1} << 63));
  }

  CHECK_THROWS_AS(freaksearch::limit_from_js(-1.0), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::limit_from_js(1.5), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::limit_from_js(std::numeric_limits<double>::quiet_NaN()), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::limit_from_js(std::numeric_limits<double>::infinity()), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::limit_from_js(-std::numeric_limits<double>::infinity()), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::limit_from_js(1e20), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::limit_from_js(one_past_max), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::limit_from_js(std::numeric_limits<double>::max()), std::invalid_argument);
}

TEST_CASE("JS thread count must be an integer from 1 to 64") {
  CHECK(freaksearch::thread_count_from_js(1.0) == 1u);
  CHECK(freaksearch::thread_count_from_js(64.0) == 64u);
  CHECK_THROWS_AS(freaksearch::thread_count_from_js(0.0), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::thread_count_from_js(-0.0), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::thread_count_from_js(1.5), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::thread_count_from_js(65.0), std::invalid_argument);
}

TEST_CASE("JS matcher options stay in the threshold and uint32_t length domains") {
  CHECK(freaksearch::threshold_from_js(0.0) == 0.0);
  CHECK(freaksearch::threshold_from_js(1.0) == 1.0);
  CHECK_THROWS_AS(freaksearch::threshold_from_js(-0.1), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::threshold_from_js(1.1), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::threshold_from_js(std::numeric_limits<double>::quiet_NaN()), std::invalid_argument);

  constexpr auto max_length = std::numeric_limits<std::uint32_t>::max();
  CHECK(freaksearch::min_match_char_length_from_js(1.0) == 1u);
  CHECK(freaksearch::min_match_char_length_from_js(static_cast<double>(max_length)) == max_length);
  CHECK_THROWS_AS(freaksearch::min_match_char_length_from_js(static_cast<double>(max_length) + 1.0), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::min_match_char_length_from_js(1.5), std::invalid_argument);
  CHECK_THROWS_AS(freaksearch::min_match_char_length_from_js(0.0), std::invalid_argument);
}
