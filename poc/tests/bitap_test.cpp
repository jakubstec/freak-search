#include "test.hpp"

#include "bitap.hpp"
#include "normalize.hpp"
#include "snapshot.hpp"

POC_TEST(bitap_typo_matches_john) {
  poc::Document doc{"7", "John Smith", "john@example.com"};
  const auto snap = poc::build_snapshot({doc});
  const auto q = poc::normalize("jhon");
  auto hits = poc::bitap_search(snap, q, 0.6f, 20);
  POC_ASSERT(!hits.empty());
  POC_ASSERT(hits[0].doc_index == 0);
}

POC_TEST(bitap_miss_returns_nothing) {
  poc::Document doc{"7", "John Smith", "john@example.com"};
  const auto snap = poc::build_snapshot({doc});
  const auto q = poc::normalize("zzzznotfound");
  auto hits = poc::bitap_search(snap, q, 0.6f, 20);
  POC_ASSERT(hits.empty());
}
