#include "search_fixture.h"

#include <freak/pool.h>
#include <freak/search.h>

#include <atomic>
#include <chrono>
#include <cstdint>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace {

using Cols = std::vector<std::vector<std::string>>;
using Keys = std::vector<freak::KeySpec>;

constexpr std::string_view kHeavyQuery =
    "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz";

}  // namespace

TEST_SUITE("cancel") {

TEST_CASE("GenerationCounter and SearchResult distinguish cancelled scans from empty matches") {
  freak::GenerationCounter counter;
  CHECK(counter.current() == 0u);
  CHECK_FALSE((freak::CancelToken{}).is_cancelled());

  const freak::CancelToken initial{&counter, 0u};
  CHECK_FALSE(initial.is_cancelled());
  const std::uint64_t g1 = counter.next();
  CHECK((g1 == 1u && counter.current() == 1u && initial.is_cancelled()));
  const freak::CancelToken active{&counter, g1};
  CHECK_FALSE(active.is_cancelled());
  CHECK(counter.next() == 2u);
  CHECK(active.is_cancelled());

  freak::Index empty_idx(2);
  CHECK(empty_idx.generation() == 0u);
  const std::uint64_t reserved = empty_idx.next_generation();
  const std::uint64_t newer = empty_idx.cancel();
  CHECK((reserved == 1u && newer == 2u && empty_idx.generation() == 2u));

  const auto stale_on_empty = empty_idx.search_cancellable("jhon", reserved);
  CHECK((stale_on_empty.cancelled() && !stale_on_empty.completed() && stale_on_empty.generation == reserved &&
         stale_on_empty.hits.empty()));
  const auto fresh_on_empty = empty_idx.search_cancellable("jhon", newer);
  CHECK((fresh_on_empty.completed() && !fresh_on_empty.cancelled() && fresh_on_empty.generation == newer &&
         fresh_on_empty.hits.empty()));

  freak::Index idx(2);
  idx.set_documents(
      {"1", "2", "3", "4", "5"},
      Keys{{"name", 1.0}},
      Cols{{"John Smith", "Jon Snow", "Johannes Berg", "Jos\xC3\xA9 Garc\xC3\xAD" "a", "Smith & Co"}});

  const auto no_hits = idx.search_cancellable("zzzznotfound", {.threshold = 0.0});
  CHECK((no_hits.completed() && !no_hits.cancelled() && no_hits.hits.empty()));

  const std::uint64_t stale_gen = idx.next_generation();
  (void)idx.cancel();
  for (std::string_view q : {std::string_view{"jhon"}, std::string_view{""}}) {
    const auto stale = idx.search_cancellable(q, stale_gen, {.limit = 3u});
    CHECK((stale.cancelled() && stale.hits.empty() && stale.generation == stale_gen));
  }
  const auto stale_zero_limit = idx.search_cancellable("jhon", stale_gen, {.limit = 0u});
  CHECK((stale_zero_limit.cancelled() && stale_zero_limit.hits.empty()));

  const auto snap = idx.snapshot();
  REQUIRE(snap != nullptr);
  const auto standalone_ok = freak::search_cancellable(*snap, "jhon", {.limit = 2u}, {&counter, counter.current()});
  CHECK((standalone_ok.completed() && standalone_ok.hits == idx.search("jhon", {.limit = 2u})));
}

TEST_CASE("ThreadPool try_parallel_for stops on chunk boundaries and propagates exceptions") {
  freak::ThreadPool single(1);
  CHECK(single.try_parallel_for(0u, 64u, [](std::size_t, std::size_t, std::size_t) { return false; }));
  std::size_t single_seen = 0;
  const bool single_ok = single.try_parallel_for(1024u, 64u, [&](std::size_t w, std::size_t b, std::size_t e) {
    CHECK((w == 0u && e - b == 64u));
    single_seen += (e - b);
    return single_seen < 128u;
  });
  CHECK((!single_ok && single_seen == 128u && single.dispatched_job_count() == 0u));

  freak::ThreadPool pool(8);
  std::atomic<std::size_t> visited{0};
  const bool all_ok = pool.try_parallel_for(500u, [&](std::size_t, std::size_t b, std::size_t e) {
    visited.fetch_add(e - b, std::memory_order_relaxed);
    return true;
  });
  CHECK((all_ok && visited.load() == 500u));

  freak::GenerationCounter gen;
  const freak::CancelToken token{&gen, gen.next()};
  std::atomic<bool> chunk_entered{false};
  std::atomic<std::size_t> chunks_run{0};
  constexpr std::size_t kItems = 64u * 2000u;

  std::thread canceller([&] {
    while (!chunk_entered.load(std::memory_order_acquire)) std::this_thread::yield();
    (void)gen.next();
  });
  const bool completed = pool.try_parallel_for(kItems, 64u, [&](std::size_t, std::size_t, std::size_t) {
    if (token.is_cancelled()) return false;
    chunk_entered.store(true, std::memory_order_release);
    chunks_run.fetch_add(1u, std::memory_order_relaxed);
    for (int spin = 0; spin < 400 && !token.is_cancelled(); ++spin) std::this_thread::yield();
    return !token.is_cancelled();
  });
  canceller.join();
  CHECK((!completed && chunks_run.load() > 0u && chunks_run.load() < 2000u));

  std::atomic<bool> worker_threw{false};
  CHECK_THROWS_AS(pool.try_parallel_for(256u, 64u, [&](std::size_t w, std::size_t b, std::size_t) -> bool {
    if (w == 0u && b == 0u) {
      for (int i = 0; i < 100 && !worker_threw.load(std::memory_order_relaxed); ++i)
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
      return false;
    }
    if (w > 0u) {
      worker_threw.store(true, std::memory_order_relaxed);
      throw std::runtime_error("cancel worker boom");
    }
    return true;
  }), std::runtime_error);
  CHECK(worker_threw.load());
}

TEST_CASE("Newer generation aborts an in-flight large-corpus scan early without publishing results") {
  const auto root = freak_test::load_search_fixture();
  freak_test::SnapshotFixtureCache cache(root.at("corpora"));
  const auto snap_40k = cache.get("contacts_40k", {});
  const std::size_t total_fields = snap_40k->field_count();
  REQUIRE(total_fields == 80000u);

  freak::Index idx(4);
  idx.set_snapshot(snap_40k);
  const auto expected_jhon = idx.search("jhon", {.limit = 20u});
  REQUIRE(expected_jhon.size() == 20u);

  // `threshold = 1.0` matches every record if allowed to finish, proving cancelled queries publish nothing.
  const freak::SearchOptions heavy_opts{.threshold = 1.0, .limit = 20u};
  bool aborted_mid_scan = false;
  for (int attempt = 0; attempt < 6 && !aborted_mid_scan; ++attempt) {
    const std::uint64_t jobs_before = idx.dispatched_job_count();
    std::thread cancel_thread([&] {
      while (idx.dispatched_job_count() == jobs_before) std::this_thread::yield();
      std::this_thread::sleep_for(std::chrono::milliseconds(2 << attempt));
      (void)idx.cancel();
    });
    const auto cancelled_res = idx.search_cancellable(kHeavyQuery, heavy_opts);
    cancel_thread.join();
    if (cancelled_res.cancelled() && idx.last_scanned_fields() > 0u &&
        idx.last_scanned_fields() < total_fields) {
      CHECK(cancelled_res.hits.empty());
      aborted_mid_scan = true;
    }
  }
  CHECK(aborted_mid_scan);

  // Newer `search_cancellable` from a second thread preempts the older scan and publishes the fresh top-20.
  const std::uint64_t jobs_before_preempt = idx.dispatched_job_count();
  freak::SearchResult older_res;
  freak::SearchResult newer_res;
  std::thread newer_thread([&] {
    while (idx.dispatched_job_count() == jobs_before_preempt) std::this_thread::yield();
    newer_res = idx.search_cancellable("jhon", {.limit = 20u});
  });
  older_res = idx.search_cancellable(kHeavyQuery, heavy_opts);
  newer_thread.join();

  CHECK((older_res.cancelled() && older_res.hits.empty()));
  CHECK((newer_res.completed() && newer_res.generation > older_res.generation && newer_res.hits == expected_jhon));
  CHECK(idx.last_scanned_fields() == total_fields);

  // Inline single-thread `search_cancellable` also checks cancellation once per 64-field batch.
  freak::SearchScratch single_scratch;
  bool caught_mid_scan = false;
  for (int attempt = 0; attempt < 6 && !caught_mid_scan; ++attempt) {
    freak::GenerationCounter counter;
    const freak::CancelToken token{&counter, counter.next()};
    std::atomic<bool> started{false};
    std::thread stopper([&] {
      while (!started.load(std::memory_order_acquire)) std::this_thread::yield();
      std::this_thread::sleep_for(std::chrono::milliseconds(2 << attempt));
      (void)counter.next();
    });
    started.store(true, std::memory_order_release);
    const auto res = freak::search_cancellable(*snap_40k, kHeavyQuery, heavy_opts, token, single_scratch);
    stopper.join();
    if (res.cancelled() && single_scratch.last_scanned_fields > 0u &&
        single_scratch.last_scanned_fields < total_fields) {
      CHECK(res.hits.empty());
      caught_mid_scan = true;
    }
  }
  CHECK(caught_mid_scan);
}

TEST_CASE("Index survives concurrent snapshot swaps, cancellations, and queries under TSan") {
  constexpr std::size_t kRecords = 1024;
  std::vector<std::string> ids(kRecords), names_a(kRecords), names_b(kRecords);
  for (std::size_t i = 0; i < kRecords; ++i) {
    ids[i] = std::to_string(i);
    names_a[i] = (i % 2u == 0u) ? "John Smith" : "Smith & Co";
    names_b[i] = (i % 2u == 0u) ? "Jon Snow" : "Johannes Berg";
  }
  const Keys keys{{"name", 1.0}};
  const auto snap_a = freak::build_snapshot(ids, keys, Cols{names_a});
  const auto snap_b = freak::build_snapshot(ids, keys, Cols{names_b});
  const auto expected_a = freak::search(*snap_a, "jhon", {.limit = 5u});
  const auto expected_b = freak::search(*snap_b, "jhon", {.limit = 5u});

  freak::Index idx(8);
  idx.set_snapshot(snap_a);
  std::atomic<bool> stop{false};

  std::thread swapper([&] {
    for (int i = 0; i < 80; ++i) {
      idx.set_snapshot((i % 2 == 0) ? snap_b : snap_a);
      std::this_thread::yield();
    }
    stop.store(true, std::memory_order_release);
  });
  std::thread canceller([&] {
    while (!stop.load(std::memory_order_acquire)) {
      (void)idx.cancel();
      std::this_thread::sleep_for(std::chrono::microseconds(150));
    }
  });
  const auto worker = [&] {
    for (int q = 0; !stop.load(std::memory_order_acquire) || q < 25; ++q) {
      const auto res = idx.search_cancellable("jhon", {.limit = 5u});
      if (res.cancelled()) {
        CHECK(res.hits.empty());
      } else {
        CHECK((res.hits == expected_a || res.hits == expected_b));
      }
    }
  };
  std::thread r1(worker), r2(worker), r3(worker);
  swapper.join();
  canceller.join();
  r1.join();
  r2.join();
  r3.join();

  const auto final_res = idx.search_cancellable("jhon", {.limit = 5u});
  CHECK((final_res.completed() && (final_res.hits == expected_a || final_res.hits == expected_b)));
}

}  // TEST_SUITE("cancel")

TEST_CASE("allTerms cancels between pool batches and does not publish an intermediate intersection") {
  constexpr std::size_t kRecords = 8192u;
  const auto snap = freak::build_snapshot(
      std::vector<std::string>(kRecords, "id"),
      Keys{{"name", 1.0}},
      Cols{std::vector<std::string>(kRecords, std::string(200u, 'a'))});
  freak::Index idx(4);
  idx.set_snapshot(snap);
  const freak::SearchOptions opts{.limit = 2u, .query_mode = freak::QueryMode::AllTerms};
  const auto jobs_before = idx.dispatched_job_count();
  std::atomic<bool> finished{false};
  std::thread canceller([&] {
    while (idx.dispatched_job_count() < jobs_before + 2u) {
      if (finished.load(std::memory_order_acquire)) return;
      std::this_thread::yield();
    }
    (void)idx.cancel();
  });
  const auto result = idx.search_cancellable(std::string("a ") + std::string(kHeavyQuery), opts);
  finished.store(true, std::memory_order_release);
  canceller.join();
  CHECK(result.cancelled());
  CHECK(result.hits.empty());
  CHECK(idx.dispatched_job_count() == jobs_before + 2u);
  CHECK(idx.last_scanned_fields() >= kRecords);
  CHECK(idx.last_scanned_fields() < 2u * kRecords);

  const auto retried = idx.search_cancellable("a aa", opts);
  REQUIRE(retried.completed());
  REQUIRE(retried.hits.size() == 2u);
  CHECK(retried.hits[0].record_index == 0u);
  CHECK(retried.hits[1].record_index == 1u);
}
