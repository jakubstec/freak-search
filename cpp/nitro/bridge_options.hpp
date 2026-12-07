#pragma once

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <optional>
#include <stdexcept>

namespace freaksearch {

// JS numbers arrive as doubles. Every finite value past 2^53 is an integer, so a
// floor check alone still lets through magnitudes that do not fit in size_t.
// Casting those is undefined behavior. 2^digits is the first value that does not fit.
inline std::optional<std::size_t> limit_from_js(std::optional<double> limit) {
  if (!limit.has_value()) return std::nullopt;
  const double value = *limit;
  const double one_past_max = std::ldexp(1.0, std::numeric_limits<std::size_t>::digits);
  if (!std::isfinite(value) || value < 0.0 || std::floor(value) != value || !(value < one_past_max)) {
    throw std::invalid_argument("limit must be a non-negative integer");
  }
  return static_cast<std::size_t>(value);
}

// The pool is fixed at construction. 64 is the same ceiling the benchmark plan asks for.
inline std::size_t thread_count_from_js(double threads) {
  if (!std::isfinite(threads) || threads < 1.0 || threads > 64.0 || std::floor(threads) != threads) {
    throw std::invalid_argument("thread count must be an integer from 1 to 64");
  }
  return static_cast<std::size_t>(threads);
}

inline double threshold_from_js(double threshold) {
  if (!std::isfinite(threshold) || threshold < 0.0 || threshold > 1.0) {
    throw std::invalid_argument("threshold must be a finite number from 0 to 1");
  }
  return threshold;
}

inline std::uint32_t min_match_char_length_from_js(double length) {
  if (!std::isfinite(length) || length < 1.0 || length > std::numeric_limits<std::uint32_t>::max() ||
      std::floor(length) != length) {
    throw std::invalid_argument("minMatchCharLength must be an integer from 1 to 4294967295");
  }
  return static_cast<std::uint32_t>(length);
}

}  // namespace freaksearch
