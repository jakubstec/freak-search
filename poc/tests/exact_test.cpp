#include "test.hpp"

#include "exact.hpp"
#include "normalize.hpp"
#include "snapshot.hpp"

POC_TEST(exact_contains_and_prefix) {
  poc::Document doc{"42", "John Smith", "john@smith.com"};
  const auto snap = poc::build_snapshot({doc});
  const auto q = poc::normalize("john");
  auto hits = poc::exact_search(snap, q, false, 20);
  POC_ASSERT(hits.size() == 1);
  POC_ASSERT(hits[0].doc_index == 0);

  const auto miss = poc::normalize("zzzz");
  auto none = poc::exact_search(snap, miss, false, 20);
  POC_ASSERT(none.empty());

  const auto prefix_q = poc::normalize("joh");
  auto prefix_hits = poc::exact_search(snap, prefix_q, true, 20);
  POC_ASSERT(prefix_hits.size() == 1);
}
