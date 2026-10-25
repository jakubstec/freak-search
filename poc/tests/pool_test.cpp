#include <atomic>
#include <thread>

#include "test.hpp"

#include "index.hpp"
#include "normalize.hpp"
#include "snapshot.hpp"

POC_TEST(pool_matches_single_thread) {
  std::vector<poc::Document> docs;
  for (int i = 0; i < 2000; ++i) {
    docs.push_back({std::to_string(i), "user " + std::to_string(i), "mail" + std::to_string(i) + "@x.com"});
  }
  const auto snap = poc::build_snapshot(docs);
  const auto q = poc::normalize("user 42");

  const auto single = poc::exact_search(snap, q, false, 0);
  poc::Index parallel(4);
  parallel.set_documents(docs);
  const auto multi = parallel.search("user 42", poc::SearchMode::Exact, 0.6f, 0, 4);

  POC_ASSERT(single.size() == multi.ids.size());
}

POC_TEST(pool_snapshot_swap_mid_query_safe) {
  poc::Index index(2);
  std::vector<poc::Document> small{{"1", "alpha", "a@x.com"}};
  std::vector<poc::Document> large{{"1", "alpha", "a@x.com"}, {"2", "beta", "b@x.com"}};
  index.set_documents(small);

  std::atomic<bool> done{false};
  std::thread t([&] {
    for (int i = 0; i < 200; ++i) {
      index.search("alpha", poc::SearchMode::Exact, 0.6f, 20, 2);
    }
    done = true;
  });

  for (int i = 0; i < 50; ++i) {
    index.set_documents(i % 2 == 0 ? large : small);
  }

  t.join();
  POC_ASSERT(done.load());
}
