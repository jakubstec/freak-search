#include <freak/snapshot.h>

#include <cmath>
#include <stdexcept>
#include <utility>

namespace freak {
namespace {

constexpr bool is_js_trim_whitespace(char32_t cp) noexcept {
  return (cp >= 0x09u && cp <= 0x0Du) || cp == 0x20u || cp == 0xA0u || cp == 0x1680u ||
         (cp >= 0x2000u && cp <= 0x200Au) || cp == 0x2028u || cp == 0x2029u || cp == 0x202Fu ||
         cp == 0x205Fu || cp == 0x3000u || cp == 0xFEFFu;
}

// Matches fuse `isBlank(value)` (`!value.trim().length`), omitting empty/whitespace-only fields.
bool is_fuse_blank(std::string_view utf8) noexcept {
  for (std::size_t offset = 0; offset < utf8.size();) {
    if (!is_js_trim_whitespace(decode_utf8_code_point(utf8, offset))) return false;
  }
  return true;
}

}  // namespace

std::shared_ptr<const Snapshot> build_snapshot(
    std::vector<std::string> ids,
    std::span<const KeySpec> keys,
    std::span<const std::vector<std::string>> columns,
    NormalizeOptions normalize_options) {
  if (columns.size() != keys.size()) throw std::invalid_argument("Column count must match keys");
  constexpr std::size_t kMaxUint32 = std::numeric_limits<std::uint32_t>::max();
  if (ids.size() > kMaxUint32 || keys.size() > kMaxUint32) {
    throw std::length_error("Snapshot record or key count exceeds uint32_t range");
  }

  double total_weight = 0.0;
  for (std::size_t k = 0; k < keys.size(); ++k) {
    if (!(keys[k].weight > 0.0) || !std::isfinite(keys[k].weight)) {
      throw std::invalid_argument("Key weight must be finite and positive");
    }
    if (columns[k].size() != ids.size()) {
      throw std::invalid_argument("Every column must have the same length as ids");
    }
    total_weight += keys[k].weight;
  }
  if (!keys.empty() && !std::isfinite(total_weight)) {
    throw std::invalid_argument("Sum of key weights must be finite");
  }

  auto snap = std::make_shared<Snapshot>();
  snap->normalize_options = normalize_options;
  snap->ids = std::move(ids);
  if (!keys.empty()) {
    snap->keys.reserve(keys.size());
    for (const KeySpec& key : keys) snap->keys.push_back({key.name, key.weight / total_weight});
  }
  if (snap->ids.empty() || keys.empty()) return snap;

  std::size_t total_fields = 0;
  std::size_t total_blob_units = 0;
  std::size_t total_map_units = 0;
  for (std::size_t r = 0; r < snap->ids.size(); ++r) {
    for (std::size_t k = 0; k < keys.size(); ++k) {
      const std::string_view raw = columns[k][r];
      if (raw.size() > kMaxUint32) throw std::length_error("Field length exceeds uint32_t range");
      if (is_fuse_blank(raw)) continue;
      const NormalizedMeasure m = measure_normalized_utf8(raw, normalize_options);
      if (m.normalized_length == 0u) continue;
      ++total_fields;
      total_blob_units += m.normalized_length;
      if (!m.is_identity_map) total_map_units += m.normalized_length;
    }
  }
  if (total_fields == 0u) return snap;

  snap->fields.reserve(total_fields);
  snap->blob.reserve(total_blob_units);
  if (total_map_units > 0u) snap->index_maps.reserve(total_map_units);

  for (std::size_t r = 0; r < snap->ids.size(); ++r) {
    for (std::size_t k = 0; k < keys.size(); ++k) {
      const std::string_view raw = columns[k][r];
      if (is_fuse_blank(raw)) continue;

      bool needs_map = false;
      if (total_map_units > 0u) {
        const NormalizedMeasure m = measure_normalized_utf8(raw, normalize_options);
        if (m.normalized_length == 0u) continue;
        needs_map = !m.is_identity_map;
      }

      const std::size_t offset = snap->blob.size();
      const std::size_t map_offset = needs_map ? snap->index_maps.size() : kNoIndexMap;
      const NormalizeStats stats = append_normalized_utf8(
          raw, normalize_options, snap->blob, needs_map ? &snap->index_maps : nullptr);
      const std::size_t length = snap->blob.size() - offset;
      if (length == 0u) continue;

      snap->fields.push_back(SnapshotField{
          offset,
          map_offset,
          static_cast<std::uint32_t>(length),
          static_cast<std::uint32_t>(r),
          static_cast<std::uint32_t>(k),
          stats.source_utf16_length,
          compute_field_norm(raw),
      });
    }
  }
  return snap;
}

SnapshotSlot::SnapshotSlot(std::shared_ptr<const Snapshot> initial) noexcept
    : current_(std::move(initial)) {}

std::shared_ptr<const Snapshot> SnapshotSlot::load() const noexcept {
  std::lock_guard<std::mutex> lock(mutex_);
  return current_;
}

void SnapshotSlot::store(std::shared_ptr<const Snapshot> next) noexcept {
  std::shared_ptr<const Snapshot> old;
  {
    std::lock_guard<std::mutex> lock(mutex_);
    old = std::move(current_);
    current_ = std::move(next);
  }
}

}  // namespace freak
