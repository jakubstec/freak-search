#pragma once

#include <chrono>
#include <cstdint>
#include <vector>

namespace poc {

using Clock = std::chrono::steady_clock;

inline double elapsed_ms(Clock::time_point start, Clock::time_point end) {
  return std::chrono::duration<double, std::milli>(end - start).count();
}

double percentile(std::vector<double> samples, double p);

}  // namespace poc
