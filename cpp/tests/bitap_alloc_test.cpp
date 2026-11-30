#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <doctest/doctest.h>

#include <freak/bitap.h>
#include <freak/normalize.h>
#include <freak/search.h>
#include <freak/snapshot.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <cstddef>
#include <cstdlib>
#include <new>
#include <string>
#include <utility>
#include <vector>

namespace {

std::atomic<std::size_t> g_allocations{0};

void* alloc_raw(std::size_t size) {
  g_allocations.fetch_add(1u, std::memory_order_relaxed);
  if (void* ptr = std::malloc(size == 0u ? 1u : size)) return ptr;
  throw std::bad_alloc();
}

void* alloc_aligned(std::size_t size, std::size_t alignment) {
  g_allocations.fetch_add(1u, std::memory_order_relaxed);
  const std::size_t align = std::max(alignment, sizeof(void*));
  const std::size_t rounded = ((size == 0u ? 1u : size) + align - 1u) & ~(align - 1u);
  if (void* ptr = std::aligned_alloc(align, rounded)) return ptr;
  throw std::bad_alloc();
}

}  // namespace

void* operator new(std::size_t size) { return alloc_raw(size); }
void* operator new[](std::size_t size) { return alloc_raw(size); }
void* operator new(std::size_t size, std::align_val_t a) { return alloc_aligned(size, static_cast<std::size_t>(a)); }
void* operator new[](std::size_t size, std::align_val_t a) { return alloc_aligned(size, static_cast<std::size_t>(a)); }
void operator delete(void* ptr) noexcept { std::free(ptr); }
void operator delete[](void* ptr) noexcept { std::free(ptr); }
void operator delete(void* ptr, std::size_t) noexcept { std::free(ptr); }
void operator delete[](void* ptr, std::size_t) noexcept { std::free(ptr); }
void operator delete(void* ptr, std::align_val_t) noexcept { std::free(ptr); }
void operator delete[](void* ptr, std::align_val_t) noexcept { std::free(ptr); }
void operator delete(void* ptr, std::size_t, std::align_val_t) noexcept { std::free(ptr); }
void operator delete[](void* ptr, std::size_t, std::align_val_t) noexcept { std::free(ptr); }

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

TEST_CASE("40k-record snapshot builds without buffer reallocation") {
  constexpr std::size_t kRecords = 40000;
  const std::array<const char*, 5> names = {
      "John Smith", "Jon Snow", "Johannes Berg", "Jos\xC3\xA9 Garc\xC3\xAD" "a", "Stra\xC3\x9F" "e M\xC3\xBCller"};
  const std::array<const char*, 5> emails = {
      "john@x.com", "js@night.org", "hannes@x.com", "jose@x.com", "office@smith.com"};

  const std::vector<freak::KeySpec> keys = {{"name", 1.0}, {"email", 0.5}};
  std::vector<std::string> ids;
  std::vector<std::vector<std::string>> cols(2);
  ids.reserve(kRecords);
  cols[0].reserve(kRecords);
  cols[1].reserve(kRecords);
  for (std::size_t i = 0; i < kRecords; ++i) {
    ids.push_back(std::to_string(i));
    cols[0].emplace_back(names[i % names.size()]);
    cols[1].emplace_back(emails[i % emails.size()]);
  }

  const std::size_t before = g_allocations;
  const auto snap = freak::build_snapshot(std::move(ids), keys, cols);
  const std::size_t allocations = g_allocations - before;

  REQUIRE(snap != nullptr);
  CHECK(snap->record_count() == kRecords);
  CHECK(snap->field_count() == kRecords * 2u);
  CHECK(snap->blob.size() == snap->blob.capacity());
  CHECK(snap->fields.size() == snap->fields.capacity());
  CHECK(snap->index_maps.size() == snap->index_maps.capacity());
  CHECK(snap->index_maps.size() > 0u);
  // 1 make_shared + 1 keys + 1 fields + 1 blob + 1 index_maps = 5 allocations total.
  CHECK(allocations <= 5u);

  freak::SearchOptions mapped_opts{.limit = 20u};
  freak::SearchScratch mapped_scratch;
  REQUIRE(freak::search(*snap, "muller", mapped_opts, mapped_scratch).size() == 20u);
  const std::size_t mapped_before = g_allocations;
  const auto mapped_hits = freak::search(*snap, "muller", mapped_opts, mapped_scratch);
  const std::size_t mapped_allocations = g_allocations - mapped_before;
  REQUIRE(mapped_hits.size() == 20u);
  CHECK(mapped_hits[0].matches == std::vector<freak::FieldMatch>{{"name", {{7u, 12u}}}});
  // Top-20 mapped winners still allocate only 1 result vector + 20 matches + 20 remapped indices.
  CHECK(mapped_allocations == 41u);
}

TEST_CASE("40k-record snapshot with identity maps omits index_maps allocation") {
  constexpr std::size_t kRecords = 40000;
  const std::array<const char*, 5> names = {
      "John Smith", "Jon Snow", "Johannes Berg", "Jos\xC3\xA9 Garc\xC3\xAD" "a", "Smith & Co"};
  const std::array<const char*, 5> emails = {
      "john@x.com", "js@night.org", "hannes@x.com", "jose@x.com", "office@smith.com"};

  const std::vector<freak::KeySpec> keys = {{"name", 1.0}, {"email", 0.5}};
  std::vector<std::string> ids;
  std::vector<std::vector<std::string>> cols(2);
  ids.reserve(kRecords);
  cols[0].reserve(kRecords);
  cols[1].reserve(kRecords);
  for (std::size_t i = 0; i < kRecords; ++i) {
    ids.push_back(std::to_string(i));
    cols[0].emplace_back(names[i % names.size()]);
    cols[1].emplace_back(emails[i % emails.size()]);
  }

  const std::size_t before = g_allocations;
  const auto snap = freak::build_snapshot(std::move(ids), keys, cols);
  const std::size_t allocations = g_allocations - before;

  REQUIRE(snap != nullptr);
  CHECK(snap->record_count() == kRecords);
  CHECK(snap->field_count() == kRecords * 2u);
  CHECK(snap->blob.size() == snap->blob.capacity());
  CHECK(snap->fields.size() == snap->fields.capacity());
  CHECK(snap->index_maps.empty());
  CHECK(snap->index_maps.capacity() == 0u);
  // 1 make_shared + 1 keys + 1 fields + 1 blob = 4 allocations total.
  CHECK(allocations <= 4u);

  freak::SearchOptions score_only_opts;
  score_only_opts.include_matches = false;
  score_only_opts.limit = 20u;
  freak::SearchScratch scratch;
  const char* long_query = "John Smith, Jon Snow and Johannes Berg";
  REQUIRE(freak::search(*snap, long_query, score_only_opts, scratch).size() == 20u);

  const std::size_t score_only_before = g_allocations;
  const auto score_only_hits = freak::search(*snap, long_query, score_only_opts, scratch);
  const std::size_t score_only_allocations = g_allocations - score_only_before;

  REQUIRE(score_only_hits.size() == 20u);
  // Warm SearchScratch reuses query/chunk/score/heap buffers; only the top-20 result vector allocates.
  CHECK(score_only_allocations == 1u);

  freak::SearchOptions match_opts;
  match_opts.limit = 20u;
  REQUIRE(freak::search(*snap, long_query, match_opts, scratch).size() == 20u);

  const std::size_t match_before = g_allocations;
  const auto hits = freak::search(*snap, long_query, match_opts, scratch);
  const std::size_t match_allocations = g_allocations - match_before;

  REQUIRE(hits.size() == 20u);
  // Ranges are extracted only for the 20 top-K winners (1 result vector + 20 matches + 20 indices).
  CHECK(match_allocations == 41u);

  freak::ThreadPool pool(8);
  freak::SearchScratch par_scratch;
  freak::SearchOptions par_opts = score_only_opts;
  par_opts.min_match_char_length = 2u;
  REQUIRE(freak::search(*snap, long_query, par_opts, pool, par_scratch).size() == 20u);
  freak::BitapSearcher jhon_warm(u"jhon", {.ignore_location = true, .min_match_char_length = 2u});
  for (auto& slot : par_scratch.worker_bitap) {
    for (std::size_t f = 0; f < 10u; ++f) {
      par_scratch.searcher.search_in(snap->field_text(f), slot.bitap);
      jhon_warm.search_in(snap->field_text(f), slot.bitap);
    }
  }
  const std::size_t parallel_before = g_allocations.load(std::memory_order_relaxed);
  for (int i = 0; i < 10; ++i) REQUIRE(freak::search(*snap, "jhon", par_opts, pool, par_scratch).size() == 20u);
  CHECK(g_allocations.load(std::memory_order_relaxed) - parallel_before == 10u);

  freak::Index single_index(1);
  single_index.set_snapshot(snap);
  REQUIRE(single_index.search(long_query, score_only_opts).size() == 20u);
  const std::size_t index_before = g_allocations.load(std::memory_order_relaxed);
  REQUIRE(single_index.search("jhon", score_only_opts).size() == 20u);
  CHECK(g_allocations.load(std::memory_order_relaxed) - index_before == 1u);

  const std::uint64_t stale_gen = single_index.next_generation();
  (void)single_index.cancel();
  const std::size_t cancel_before = g_allocations.load(std::memory_order_relaxed);
  CHECK(single_index.search_cancellable("jhon", stale_gen, score_only_opts).cancelled());
  CHECK(g_allocations.load(std::memory_order_relaxed) - cancel_before == 0u);
  const auto ok_res = single_index.search_cancellable("jhon", score_only_opts);
  CHECK((ok_res.completed() && ok_res.hits.size() == 20u));
  CHECK(g_allocations.load(std::memory_order_relaxed) - cancel_before == 1u);
}
