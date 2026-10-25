#include <cstring>

#include "test.hpp"
#include "snapshot.hpp"

POC_TEST(snapshot_offsets_and_swap) {
  poc::Document a{"1", "John Smith", "john@example.com"};
  poc::Document b{"2", "Jane Doe", "jane@example.com"};
  poc::Snapshot snap = poc::build_snapshot({a, b});

  POC_ASSERT(snap.doc_count() == 2);
  POC_ASSERT(snap.field_count() == 4);
  POC_ASSERT(snap.field_offsets[0] == 0);
  POC_ASSERT(snap.field_lengths[0] == a.name.size());
  POC_ASSERT(snap.doc_indices[0] == 0);
  POC_ASSERT(snap.field_ids[0] == 0);

  const uint8_t* name = snap.blob.data() + snap.field_offsets[0];
  POC_ASSERT(std::memcmp(name, "john smith", a.name.size()) == 0);

  poc::SnapshotStore store;
  store.set_documents({a});
  auto held = store.current();
  store.set_documents({a, b});
  POC_ASSERT(held->doc_count() == 1);
  POC_ASSERT(store.doc_count() == 2);
  POC_ASSERT(store.byte_size() > held->byte_size());
}

POC_TEST(snapshot_memory_accounting) {
  std::vector<poc::Document> docs;
  for (int i = 0; i < 100; ++i) {
    docs.push_back({std::to_string(i), "Name " + std::to_string(i), "user" + std::to_string(i) + "@x.com"});
  }
  const auto snap = poc::build_snapshot(docs);
  POC_ASSERT(snap.doc_count() == 100);
  POC_ASSERT(snap.byte_size() > 0);
  POC_ASSERT(snap.field_count() == 200);
}
