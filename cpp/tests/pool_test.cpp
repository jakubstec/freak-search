#include "search_fixture.h"

#include <freak/pool.h>
#include <freak/search.h>

#include <array>
#include <atomic>
#include <cstdint>
#include <string>
#include <thread>
#include <vector>

namespace {

using Cols = std::vector<std::vector<std::string>>;
using Keys = std::vector<freak::KeySpec>;

std::shared_ptr<const freak::Snapshot> build_single_key_corpus(std::size_t field_count) {
  std::vector<std::string> ids(field_count);
  std::vector<std::string> names(field_count);
  for (std::size_t i = 0; i < field_count; ++i) {
    ids[i] = std::to_string(i);
    names[i] = (i % 4u == 0u) ? "Jon Snow" : ((i % 2u == 0u) ? "John Smith" : "Smith & Co");
  }
  return freak::build_snapshot(std::move(ids), Keys{{"name", 1.0}}, Cols{std::move(names)});
}

}  // namespace

TEST_CASE("ThreadPool executes 20000 tasks across 8 threads without races or missed items") {
  constexpr std::size_t kThreads = 8;
  constexpr std::size_t kIterations = 20000;
  constexpr std::size_t kTotalItems = 1024;

  freak::ThreadPool pool(kThreads);
  REQUIRE(pool.thread_count() == kThreads);
  std::vector<std::uint32_t> stamps(kTotalItems, 0u);
  std::atomic<bool> bad{false};

  for (std::uint32_t iter = 1; iter <= kIterations; ++iter) {
    pool.parallel_for(
        kTotalItems, freak::kFieldChunkSize, [&](std::size_t w, std::size_t begin, std::size_t end) {
          if (w >= kThreads || begin >= end || end - begin > freak::kFieldChunkSize ||
              (begin % freak::kFieldChunkSize) != 0u) {
            bad.store(true, std::memory_order_relaxed);
          }
          for (std::size_t i = begin; i < end; ++i) {
            if (stamps[i] != iter - 1u) bad.store(true, std::memory_order_relaxed);
            stamps[i] = iter;
          }
        });
  }

  CHECK_FALSE(bad.load(std::memory_order_relaxed));
  CHECK(pool.dispatched_job_count() == kIterations);
  for (std::uint32_t stamp : stamps) CHECK(stamp == kIterations);
}

TEST_CASE("ThreadPool handles zero, single-thread, tail-chunk, and concurrent caller edges") {
  CHECK(freak::ThreadPool(0).thread_count() == 1u);
  CHECK(freak::default_thread_count() >= 1u);

  freak::ThreadPool single_pool(1);
  std::size_t inline_calls = 0;
  single_pool.parallel_for(200u, 64u, [&](std::size_t w, std::size_t b, std::size_t e) {
    CHECK((w == 0u && b == 0u && e == 200u));
    ++inline_calls;
  });
  CHECK(inline_calls == 1u);
  CHECK(single_pool.dispatched_job_count() == 0u);

  freak::ThreadPool pool(4);
  pool.parallel_for(0u, 64u, [](std::size_t, std::size_t, std::size_t) { FAIL("unreachable"); });
  CHECK(pool.dispatched_job_count() == 0u);

  for (std::size_t chunk : {std::size_t{0}, std::size_t{64}}) {
    std::vector<int> tail_hits(130u, 0);
    pool.parallel_for(130u, chunk, [&](std::size_t w, std::size_t b, std::size_t e) {
      CHECK((w < 4u && b < e && e - b <= (chunk == 0u ? 1u : chunk)));
      for (std::size_t i = b; i < e; ++i) ++tail_hits[i];
    });
    for (int v : tail_hits) CHECK(v == 1);
  }

  std::vector<int> a(512u, 0), b(512u, 0);
  const auto run_adder = [&pool](std::vector<int>& vec) {
    for (int r = 0; r < 200; ++r) {
      pool.parallel_for(vec.size(), [&vec](std::size_t, std::size_t s, std::size_t e) {
        for (std::size_t i = s; i < e; ++i) ++vec[i];
      });
    }
  };
  std::thread t1(run_adder, std::ref(a)), t2(run_adder, std::ref(b));
  t1.join();
  t2.join();
  for (int v : a) CHECK(v == 200);
  for (int v : b) CHECK(v == 200);
}

TEST_CASE("Index produces identical results on 1, 2, 4, and 8 threads across contacts_40k") {
  const auto root = freak_test::load_search_fixture();
  freak_test::SnapshotFixtureCache cache(root.at("corpora"));
  const auto snap_40k = cache.get("contacts_40k", {});

  freak::Index idx_1(1);
  std::array<freak::Index, 3> parallel{freak::Index(2), freak::Index(4), freak::Index(8)};
  idx_1.set_snapshot(snap_40k);
  for (auto& idx : parallel) idx.set_snapshot(snap_40k);

  std::size_t cases_checked = 0;
  for (const auto& entry : root.at("cases")) {
    if (entry.at("corpus").get_ref<const std::string&>() != "contacts_40k") continue;
    INFO("case=" << entry.at("id").get_ref<const std::string&>());
    const std::string& query = entry.at("query").get_ref<const std::string&>();
    const auto opts =
        freak_test::search_options_from_fixture(entry.at("options"), entry.at("searchOptions"));
    const auto expected = idx_1.search(query, opts);
    for (const auto& idx : parallel) CHECK(idx.search(query, opts) == expected);
    ++cases_checked;
  }

  CHECK(cases_checked >= 11u);
  CHECK(idx_1.dispatched_job_count() == 0u);
  CHECK(parallel[2].dispatched_job_count() > 0u);

  const freak::SearchOptions extra{.ignore_location = false, .min_match_char_length = 3u, .max_score = 0.4};
  const auto full_1 = idx_1.search("jhon", extra);
  CHECK_FALSE(full_1.empty());
  for (const auto& idx : parallel) CHECK(idx.search("jhon", extra) == full_1);
}

TEST_CASE("Index bypasses pool below kParallelFieldThreshold and survives concurrent swaps") {
  freak::Index idx(8);
  CHECK(idx.search("jhon").empty());
  const auto below = build_single_key_corpus(freak::kParallelFieldThreshold - 1u);
  const auto at_threshold = build_single_key_corpus(freak::kParallelFieldThreshold);

  idx.set_snapshot(below);
  CHECK(idx.search("jhon", {.limit = 10u}) == freak::search(*below, "jhon", {.limit = 10u}));
  CHECK(idx.dispatched_job_count() == 0u);

  idx.set_snapshot(at_threshold);
  CHECK(idx.search("jhon", {.limit = 10u}) == freak::search(*at_threshold, "jhon", {.limit = 10u}));
  CHECK(idx.dispatched_job_count() == 1u);
  CHECK(idx.search("", {.limit = 5u}).size() == 5u);
  CHECK(idx.search("jhon", {.limit = 0u}).empty());
  CHECK(idx.dispatched_job_count() == 1u);

  std::atomic<bool> stop{false};
  std::thread writer([&] {
    for (int i = 0; i < 60; ++i) {
      idx.set_documents(
          std::vector<std::string>(at_threshold->ids),
          Keys{{"name", 1.0}},
          Cols{std::vector<std::string>(
              at_threshold->record_count(), (i % 2 == 0) ? "John Smith" : "Jon Snow")});
    }
    stop.store(true, std::memory_order_release);
  });
  for (std::size_t queries = 0; !stop.load(std::memory_order_acquire) || queries < 20u; ++queries) {
    CHECK(idx.search("jhon", {.limit = 5u}).size() == 5u);
  }
  writer.join();
}
