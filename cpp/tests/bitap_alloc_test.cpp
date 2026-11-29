#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <doctest/doctest.h>

#include <freak/bitap.h>
#include <freak/normalize.h>

#include <array>
#include <cstddef>
#include <cstdlib>
#include <new>
#include <string>

namespace {

std::size_t g_allocations = 0;

}  // namespace

void* operator new(std::size_t size) {
  ++g_allocations;
  if (void* ptr = std::malloc(size == 0 ? 1 : size)) return ptr;
  throw std::bad_alloc();
}

void* operator new[](std::size_t size) {
  ++g_allocations;
  if (void* ptr = std::malloc(size == 0 ? 1 : size)) return ptr;
  throw std::bad_alloc();
}

void operator delete(void* ptr) noexcept { std::free(ptr); }
void operator delete[](void* ptr) noexcept { std::free(ptr); }
void operator delete(void* ptr, std::size_t) noexcept { std::free(ptr); }
void operator delete[](void* ptr, std::size_t) noexcept { std::free(ptr); }

TEST_CASE("bitap core does not allocate across 10000 warm calls") {
  const std::array<std::u16string, 6> texts = {
      freak::normalize_utf8("John Smith"),
      freak::normalize_utf8("Jon Snow"),
      freak::normalize_utf8("Johannes Berg"),
      freak::normalize_utf8("Jos\xC3\xA9 Garc\xC3\xAD"
                            "a"),
      freak::normalize_utf8("Smith & Co"),
      std::u16string(),
  };

  freak::BitapOptions options;
  options.location = 3;
  const freak::BitapSearcher searcher(freak::normalize_utf8("jhon"), options);
  REQUIRE(searcher.is_valid());

  freak::BitapScratch scratch;
  for (const auto& text : texts) searcher.search_in(text, scratch);

  const std::size_t before = g_allocations;
  int matches = 0;
  for (int i = 0; i < 10000; ++i) {
    matches += searcher.search_in(texts[static_cast<std::size_t>(i) % texts.size()], scratch).is_match ? 1 : 0;
  }
  const std::size_t allocations = g_allocations - before;

  CHECK(allocations == 0u);
  CHECK(matches > 0);
}
