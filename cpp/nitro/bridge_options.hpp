#pragma once

#include <cmath>
#include <cstddef>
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

}  // namespace freaksearch
