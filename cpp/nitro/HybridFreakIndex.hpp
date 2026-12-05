#pragma once

#include "HybridFreakIndexSpec.hpp"

#include <freak/search.h>

#include <memory>

namespace margelo::nitro::freaksearch {

class HybridFreakIndex : public HybridFreakIndexSpec {
 public:
  HybridFreakIndex() : HybridObject(TAG) {}

  void setDocuments(
      const std::vector<std::string>& ids,
      const std::vector<std::vector<std::string>>& fields,
      const std::vector<double>& weights) override;
  std::vector<FreakSearchHit> search(const std::string& query, const FreakSearchOptions& options) override;
  void cancel() override;
  void setThreadCount(double threads) override;
  double threadCount() override;
  std::string deviceModel() override;
  std::string buildConfiguration() override;

 private:
  // Replaced when the benchmark asks for 1, 2, or 4 threads. `Index` owns a pool, so it is not movable.
  std::unique_ptr<freak::Index> index_ = std::make_unique<freak::Index>();
  bool documents_loaded_ = false;
};

}  // namespace margelo::nitro::freaksearch
