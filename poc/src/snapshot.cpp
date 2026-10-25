#include "snapshot.hpp"

#include "normalize.hpp"

#include <cmath>
#include <memory>

namespace poc {

namespace {

constexpr float kFieldRawWeight[2] = {1.0f, 0.5f};

float compute_field_norm(const std::vector<uint8_t>& field) {
  int num_tokens = 0;
  bool in_word = false;
  for (uint8_t c : field) {
    const bool sep = (c >= 9 && c <= 13) || c == 32 || c == 160;
    if (!sep) {
      if (!in_word) {
        num_tokens++;
        in_word = true;
      }
    } else {
      in_word = false;
    }
  }
  if (num_tokens == 0) {
    num_tokens = 1;
  }
  constexpr int m = 1000;
  return static_cast<float>(std::round(m / std::pow(static_cast<double>(num_tokens), 0.5))) / m;
}

}  // namespace

Snapshot build_snapshot(const std::vector<Document>& docs) {
  Snapshot snap;
  snap.ids.reserve(docs.size());

  for (size_t doc_idx = 0; doc_idx < docs.size(); ++doc_idx) {
    const auto& doc = docs[doc_idx];
    snap.ids.push_back(doc.id);

    const std::pair<const std::string*, uint8_t> fields[] = {
        {&doc.name, 0},
        {&doc.email, 1},
    };

    for (const auto& [text, field_id] : fields) {
      snap.field_offsets.push_back(static_cast<uint32_t>(snap.blob.size()));
      std::vector<uint8_t> normalized;
      normalize_to_blob(*text, normalized);
      snap.field_lengths.push_back(static_cast<uint32_t>(normalized.size()));
      snap.doc_indices.push_back(static_cast<uint32_t>(doc_idx));
      snap.field_ids.push_back(field_id);
      snap.field_norms.push_back(compute_field_norm(normalized));
      snap.field_weights.push_back(kFieldRawWeight[field_id]);
      snap.blob.insert(snap.blob.end(), normalized.begin(), normalized.end());
    }
  }

  float weight_sum = 0.0f;
  for (float w : snap.field_weights) {
    weight_sum += w;
  }
  if (weight_sum > 0.0f) {
    for (float& w : snap.field_weights) {
      w /= weight_sum;
    }
  }

  return snap;
}

void SnapshotStore::set_documents(const std::vector<Document>& docs) {
  std::shared_ptr<const Snapshot> next = std::make_shared<Snapshot>(build_snapshot(docs));
  std::atomic_store_explicit(&snapshot_, next, std::memory_order_release);
}

std::shared_ptr<const Snapshot> SnapshotStore::current() const {
  return std::atomic_load_explicit(&snapshot_, std::memory_order_acquire);
}

size_t SnapshotStore::doc_count() const {
  const auto snap = current();
  return snap ? snap->doc_count() : 0;
}

size_t SnapshotStore::byte_size() const {
  const auto snap = current();
  return snap ? snap->byte_size() : 0;
}

}  // namespace poc
