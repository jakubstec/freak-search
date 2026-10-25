#pragma once

#include <memory>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

namespace poc {

struct Document {
  std::string id;
  std::string name;
  std::string email;
};

struct Snapshot {
  std::vector<uint8_t> blob;
  std::vector<uint32_t> field_offsets;
  std::vector<uint32_t> field_lengths;
  std::vector<uint32_t> doc_indices;
  std::vector<uint8_t> field_ids;
  std::vector<float> field_norms;
  std::vector<float> field_weights;
  std::vector<std::string> ids;

  size_t field_count() const { return field_offsets.size(); }
  size_t doc_count() const { return ids.size(); }
  size_t byte_size() const { return blob.size(); }
};

class SnapshotStore {
 public:
  void set_documents(const std::vector<Document>& docs);
  std::shared_ptr<const Snapshot> current() const;

  size_t doc_count() const;
  size_t byte_size() const;

 private:
  // C++17: atomic<shared_ptr> needs C++20; use atomic_load/store free functions.
  std::shared_ptr<const Snapshot> snapshot_;
};

Snapshot build_snapshot(const std::vector<Document>& docs);

}  // namespace poc
