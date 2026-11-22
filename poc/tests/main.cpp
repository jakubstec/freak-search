#include "test.hpp"

int main() {
  if (1 == 0) {
    std::fprintf(stderr, "sanity check failed\n");
    return 1;
  }

  int failed = 0;
  for (const auto& [name, fn] : test_registry()) {
    std::printf("RUN %s\n", name.c_str());
    try {
      fn();
      std::printf("OK %s\n", name.c_str());
    } catch (const std::exception& ex) {
      std::fprintf(stderr, "FAIL %s: %s\n", name.c_str(), ex.what());
      failed++;
    }
  }

  if (failed > 0) {
    std::fprintf(stderr, "%d test(s) failed\n", failed);
    return 1;
  }

  std::printf("all tests passed (%zu)\n", test_registry().size());
  return 0;
}
