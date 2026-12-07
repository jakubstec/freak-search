#pragma once

#include <freak/snapshot.h>

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <iterator>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <thread>
#include <utility>
#include <vector>

namespace margelo::nitro::freaksearch {

inline std::size_t projection_size_from_js(double value) {
  if (!std::isfinite(value) || value < 0 || std::trunc(value) != value ||
      value > std::numeric_limits<std::uint32_t>::max()) {
    throw std::invalid_argument("Invalid projection size or offset");
  }
  return static_cast<std::size_t>(value);
}

inline std::shared_ptr<const freak::Snapshot> build_document_snapshot(
    std::vector<std::string> ids,
    const std::vector<std::vector<std::string>>& fields,
    const std::vector<double>& weights,
    freak::NormalizeOptions options) {
  // Match keys in the columnar bridge are column indexes.
  std::vector<freak::KeySpec> keys;
  keys.reserve(weights.size());
  for (std::size_t key = 0; key < weights.size(); ++key) {
    keys.push_back({std::to_string(key), weights[key]});
  }
  return freak::build_snapshot(std::move(ids), keys, fields, options);
}

class StagedDocuments {
 public:
  StagedDocuments(std::size_t record_count, std::size_t field_count)
      : record_count_(record_count), fields_(field_count) {
    ids_.reserve(record_count_);
    for (auto& field : fields_) field.reserve(record_count_);
  }

  // Call with exclusive access. Only the thread that started staging can append.
  void append(std::size_t column, std::size_t offset, std::vector<std::string> values) {
    if (std::this_thread::get_id() != writer_) throw std::logic_error("Projection chunks crossed threads");
    if (column > fields_.size()) throw std::out_of_range("Invalid projection column");
    auto& target = column == 0 ? ids_ : fields_[column - 1];
    if (offset > record_count_ || offset != target.size() || values.size() > record_count_ - offset) {
      throw std::invalid_argument("Projection chunk is out of sequence");
    }
    target.insert(target.end(), std::make_move_iterator(values.begin()), std::make_move_iterator(values.end()));
  }

  // The caller transfers ownership to the builder before invoking this method.
  std::shared_ptr<const freak::Snapshot> build(
      const std::vector<double>& weights,
      freak::NormalizeOptions options) && {
    if (ids_.size() != record_count_) throw std::invalid_argument("Projection has incomplete IDs");
    for (const auto& field : fields_) {
      if (field.size() != record_count_) throw std::invalid_argument("Projection has incomplete fields");
    }
    return build_document_snapshot(std::move(ids_), fields_, weights, options);
  }

 private:
  const std::size_t record_count_;
  const std::thread::id writer_ = std::this_thread::get_id();
  std::vector<std::string> ids_;
  std::vector<std::vector<std::string>> fields_;
};

}  // namespace margelo::nitro::freaksearch
