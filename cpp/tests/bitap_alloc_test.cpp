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
  freak::BitapOptions match_options;
  match_options.include_matches = true;
  match_options.min_match_char_length = 2;
  freak::BitapOptions chunk_options = match_options;
  chunk_options.ignore_location = true;
  const std::array<freak::BitapSearcher, 5> searchers = {
      freak::BitapSearcher(freak::normalize_utf8("jhon"), options),
      freak::BitapSearcher(freak::normalize_utf8("jhon"), match_options),
      freak::BitapSearcher(freak::normalize_utf8("john smith"), match_options),
      freak::BitapSearcher(freak::normalize_utf8("John Smith, Jon Snow and Johannes Berg"), chunk_options),
      freak::BitapSearcher(freak::normalize_utf8("Smith & Co partners: John Smith, Jon Snow, Jose"), options),
  };

  freak::BitapScratch scratch;
  for (const auto& searcher : searchers) {
    REQUIRE(searcher.is_valid());
    for (const auto& text : texts) searcher.search_in(text, scratch);
  }

  const std::size_t before = g_allocations;
  int matches = 0;
  int chunk_matches = 0;
  std::size_t ranges = 0;
  for (int i = 0; i < 10000; ++i) {
    const std::size_t searcher_index = static_cast<std::size_t>(i) % searchers.size();
    const auto result = searchers[searcher_index].search_in(texts[static_cast<std::size_t>(i) % texts.size()], scratch);
    matches += result.is_match ? 1 : 0;
    chunk_matches += (result.is_match && searcher_index >= 3u) ? 1 : 0;
    ranges += result.indices.size();
  }
  const std::size_t allocations = g_allocations - before;

  CHECK(allocations == 0u);
  CHECK(matches > 0);
  CHECK(ranges > 0u);
  CHECK(chunk_matches > 0);
}
