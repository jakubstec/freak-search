#pragma once

#include <cstdio>
#include <cstdlib>
#include <functional>
#include <string>
#include <vector>

inline std::vector<std::pair<std::string, std::function<void()>>>& test_registry() {
  static std::vector<std::pair<std::string, std::function<void()>>> tests;
  return tests;
}

inline void register_test(const char* name, const std::function<void()>& fn) {
  test_registry().push_back({name, fn});
}

#define POC_TEST(name) \
  void name(); \
  struct POC_Test_##name { \
    POC_Test_##name() { register_test(#name, name); } \
  } poc_test_reg_##name; \
  void name()

#define POC_ASSERT(cond) \
  do { \
    if (!(cond)) { \
      std::fprintf(stderr, "ASSERT failed: %s at %s:%d\n", #cond, __FILE__, __LINE__); \
      std::exit(1); \
    } \
  } while (0)
