#include "search_fixture.h"

#include <freak/pool.h>
#include <freak/search.h>

#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <limits>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace {
using Cols = std::vector<std::vector<std::string>>;
using Keys = std::vector<freak::KeySpec>;

std::shared_ptr<const freak::Snapshot> build_single_key_corpus(std::size_t n) {
  std::vector<std::string> ids(n), names(n);
  for (std::size_t i = 0; i < n; ++i) {
    ids[i] = std::to_string(i);
    names[i] = (i % 4u == 0u) ? "Jon Snow" : ((i % 2u == 0u) ? "John Smith" : "Smith & Co");
  }
  return freak::build_snapshot(std::move(ids), Keys{{"name", 1.0}}, Cols{std::move(names)});
}
}  // namespace

TEST_CASE("ThreadPool executes 20000 tasks across 8 threads without races or missed items") {
  constexpr std::size_t kThreads = 8, kIterations = 20000, kTotalItems = 1024;
  freak::ThreadPool pool(kThreads);
  REQUIRE(pool.thread_count() == kThreads);
  std::vector<std::uint32_t> stamps(kTotalItems, 0u);
  std::atomic<bool> bad{false};
  for (std::uint32_t iter = 1; iter <= kIterations; ++iter) {
    pool.parallel_for(kTotalItems, freak::kFieldChunkSize, [&](std::size_t w, std::size_t b, std::size_t e) {
      if (w >= kThreads || b >= e || e - b > freak::kFieldChunkSize || (b % freak::kFieldChunkSize) != 0u)
        bad.store(true, std::memory_order_relaxed);
      for (std::size_t i = b; i < e; ++i) {
        if (stamps[i] != iter - 1u) bad.store(true, std::memory_order_relaxed);
        stamps[i] = iter;
      }
    });
  }
  CHECK((!bad.load(std::memory_order_relaxed) && pool.dispatched_job_count() == kIterations));
  for (std::uint32_t stamp : stamps) CHECK(stamp == kIterations);
}

TEST_CASE("ThreadPool handles edges, SIZE_MAX chunks, inline serialization, and exceptions") {
  CHECK((freak::ThreadPool(0).thread_count() == 1u && freak::default_thread_count() >= 1u));
  freak::ThreadPool single_pool(1);
  std::size_t inline_calls = 0;
  single_pool.parallel_for(200u, 64u, [&](std::size_t w, std::size_t b, std::size_t e) {
    CHECK((w == 0u && b == 0u && e == 200u));
    ++inline_calls;
  });
  CHECK((inline_calls == 1u && single_pool.dispatched_job_count() == 0u));
  freak::ThreadPool pool(4);
  pool.parallel_for(0u, 64u, [](std::size_t, std::size_t, std::size_t) { FAIL("unreachable"); });
  pool.parallel_for(64u, 64u, [](std::size_t w, std::size_t b, std::size_t e) { CHECK((w == 0u && b == 0u && e == 64u)); });
  CHECK(pool.dispatched_job_count() == 0u);
  constexpr std::size_t kMax = std::numeric_limits<std::size_t>::max(), kHalfPlusOne = kMax / 2u + 1u;
  std::atomic<std::size_t> huge_chunks{0};
  pool.parallel_for(kMax, kHalfPlusOne, [&](std::size_t w, std::size_t b, std::size_t e) {
    CHECK((w < 4u && ((b == 0u && e == kHalfPlusOne) || (b == kHalfPlusOne && e == kMax))));
    huge_chunks.fetch_add(1u, std::memory_order_relaxed);
  });
  CHECK(huge_chunks.load() == 2u);
  for (std::size_t chunk : {std::size_t{0}, std::size_t{64}}) {
    std::vector<int> tail_hits(130u, 0);
    pool.parallel_for(130u, chunk, [&](std::size_t w, std::size_t b, std::size_t e) {
      CHECK((w < 4u && b < e && e - b <= (chunk == 0u ? 1u : chunk)));
      for (std::size_t i = b; i < e; ++i) ++tail_hits[i];
    });
    for (int v : tail_hits) CHECK(v == 1);
  }
  std::array<int, 4> per_worker_scratch{};
  const auto run_shared = [&] {
    for (int r = 0; r < 150; ++r) {
      pool.parallel_for(32u, 64u, [&](std::size_t w, std::size_t, std::size_t) { ++per_worker_scratch[w]; });
      pool.parallel_for(256u, 64u, [&](std::size_t w, std::size_t, std::size_t) { ++per_worker_scratch[w]; });
    }
  };
  std::thread t1(run_shared), t2(run_shared);
  t1.join();
  t2.join();
  CHECK(per_worker_scratch[0] >= 300);
  std::atomic<bool> worker_threw{false};
  CHECK_THROWS_AS(pool.parallel_for(256u, 64u, [&](std::size_t w, std::size_t b, std::size_t) {
    if (w == 0u && b == 0u) {
      for (int i = 0; i < 100 && !worker_threw.load(std::memory_order_relaxed); ++i)
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    } else if (w > 0u) {
      worker_threw.store(true, std::memory_order_relaxed);
      throw std::runtime_error("worker boom");
    }
  }), std::runtime_error);
  CHECK(worker_threw.load());
  CHECK_THROWS_AS(pool.parallel_for(256u, 64u, [](std::size_t w, std::size_t, std::size_t) {
    if (w == 0u) throw std::logic_error("caller boom");
  }), std::logic_error);
  CHECK_THROWS_AS(pool.parallel_for(32u, 64u, [](std::size_t, std::size_t, std::size_t) {
    throw std::domain_error("inline boom");
  }), std::domain_error);
  std::atomic<int> recovered{0};
  pool.parallel_for(128u, 64u, [&](std::size_t, std::size_t b, std::size_t e) {
    recovered.fetch_add(static_cast<int>(e - b), std::memory_order_relaxed);
  });
  CHECK(recovered.load() == 128);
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
    const auto opts = freak_test::search_options_from_fixture(entry.at("options"), entry.at("searchOptions"));
    const auto expected = idx_1.search(query, opts);
    for (const auto& idx : parallel) CHECK(idx.search(query, opts) == expected);
    ++cases_checked;
  }
  CHECK((cases_checked >= 11u && idx_1.dispatched_job_count() == 0u && parallel[2].dispatched_job_count() > 0u));

  const freak::SearchOptions extra{.ignore_location = false, .min_match_char_length = 3u, .max_score = 0.4};
  const auto full_1 = idx_1.search("jhon", extra);
  CHECK_FALSE(full_1.empty());
  for (const auto& idx : parallel) CHECK(idx.search("jhon", extra) == full_1);
  freak::ThreadPool raw_pool(4);
  freak::SearchScratch raw_scratch;
  CHECK((freak::search(*snap_40k, "jhon", extra, raw_pool, raw_scratch) == full_1 && raw_scratch.worker_bitap.size() == 4u));
}

TEST_CASE("Index bypasses pool below kParallelFieldThreshold and survives concurrent swaps") {
  CHECK(freak::Index().thread_count() == freak::default_thread_count());
  freak::Index case_idx(freak::IndexOptions{.normalize = {.is_case_sensitive = true}, .threads = 2});
  case_idx.set_documents({"1"}, Keys{{"name", 1.0}}, Cols{{"John Smith"}});
  CHECK((case_idx.search("JOHN", {.threshold = 0.0}).empty() && case_idx.search("John", {.threshold = 0.0}).size() == 1u));
  freak::Index idx(8);
  CHECK(idx.search("jhon").empty());
  const auto below = build_single_key_corpus(freak::kParallelFieldThreshold - 1u);
  const auto at_threshold = build_single_key_corpus(freak::kParallelFieldThreshold);
  idx.set_snapshot(below);
  CHECK((idx.search("jhon", {.limit = 10u}) == freak::search(*below, "jhon", {.limit = 10u}) && idx.dispatched_job_count() == 0u));
  idx.set_snapshot(at_threshold);
  CHECK((idx.search("jhon", {.limit = 10u}) == freak::search(*at_threshold, "jhon", {.limit = 10u}) && idx.dispatched_job_count() == 1u));
  CHECK((idx.search("", {.limit = 5u}).size() == 5u && idx.search("jhon", {.limit = 0u}).empty() && idx.dispatched_job_count() == 1u));

  std::atomic<bool> stop{false};
  std::thread writer([&] {
    for (int i = 0; i < 60; ++i) {
      if (i % 15 == 0) idx.set_snapshot(nullptr);
      idx.set_documents(std::vector<std::string>(at_threshold->ids), Keys{{"name", 1.0}},
                        Cols{std::vector<std::string>(at_threshold->record_count(), (i % 2 == 0) ? "John Smith" : "Jon Snow")});
    }
    stop.store(true, std::memory_order_release);
  });
  const auto reader_fn = [&] {
    for (std::size_t q = 0; !stop.load(std::memory_order_acquire) || q < 15u; ++q) {
      const auto hits = idx.search("jhon", {.limit = 5u});
      CHECK((hits.empty() || hits.size() == 5u));
    }
  };
  std::thread r1(reader_fn), r2(reader_fn);
  writer.join();
  r1.join();
  r2.join();
}
