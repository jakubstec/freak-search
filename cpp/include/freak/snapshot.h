#pragma once

#include <freak/normalize.h>

#include <cstddef>
#include <cstdint>
#include <limits>
#include <memory>
#include <mutex>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace freak {

inline constexpr std::size_t kNoIndexMap = std::numeric_limits<std::size_t>::max();

struct KeySpec {
  std::string name;
  double weight = 1.0;
};

struct SnapshotField {
  std::size_t offset = 0;
  std::size_t index_map_offset = kNoIndexMap;
  std::uint32_t length = 0;
  std::uint32_t record_index = 0;
  std::uint32_t key_index = 0;
  std::uint32_t source_utf16_length = 0;
  double norm = 1.0;

  constexpr bool has_index_map() const noexcept { return index_map_offset != kNoIndexMap; }
};

struct Snapshot {
  NormalizeOptions normalize_options{};
  std::vector<KeySpec> keys;  // Weights are normalized by the sum of key weights.
  std::vector<std::string> ids;
  std::vector<SnapshotField> fields;
  std::vector<char16_t> blob;
  std::vector<std::uint32_t> index_maps;

  std::size_t record_count() const noexcept { return ids.size(); }
  std::size_t key_count() const noexcept { return keys.size(); }
  std::size_t field_count() const noexcept { return fields.size(); }

  std::u16string_view field_text(std::size_t field_index) const noexcept {
    const SnapshotField& f = fields[field_index];
    return std::u16string_view(blob.data() + f.offset, f.length);
  }

  double field_weight(std::size_t field_index) const noexcept {
    return keys[fields[field_index].key_index].weight;
  }

  std::span<const std::uint32_t> field_index_map(std::size_t field_index) const noexcept {
    const SnapshotField& f = fields[field_index];
    if (!f.has_index_map()) return {};
    return std::span<const std::uint32_t>(index_maps.data() + f.index_map_offset, f.length);
  }
};

std::shared_ptr<const Snapshot> build_snapshot(
    std::vector<std::string> ids,
    std::span<const KeySpec> keys,
    std::span<const std::vector<std::string>> columns,
    NormalizeOptions normalize_options = {});

// Thread-safe slot for an immutable Snapshot. Apple libc++ lacks C++20
// `std::atomic<std::shared_ptr<T>>`, and `std::atomic_load(&shared_ptr)` is deprecated in C++20.
class SnapshotSlot {
 public:
  SnapshotSlot() = default;
  explicit SnapshotSlot(std::shared_ptr<const Snapshot> initial) noexcept;
  SnapshotSlot(const SnapshotSlot&) = delete;
  SnapshotSlot& operator=(const SnapshotSlot&) = delete;

  std::shared_ptr<const Snapshot> load() const noexcept;
  void store(std::shared_ptr<const Snapshot> next) noexcept;

 private:
  mutable std::mutex mutex_;
  std::shared_ptr<const Snapshot> current_;
};

}  // namespace freak
