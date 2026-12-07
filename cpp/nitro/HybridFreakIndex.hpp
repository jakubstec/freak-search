#pragma once

#include "HybridFreakIndexSpec.hpp"

#include <freak/search.h>

#include <memory>
#include <mutex>

namespace margelo::nitro::freaksearch {

class HybridFreakIndex : public HybridFreakIndexSpec {
 public:
  HybridFreakIndex() : HybridObject(TAG) {}

  void configure(const FreakIndexOptions& options) override;
  void setDocuments(
      const std::vector<std::string>& ids,
      const std::vector<std::vector<std::string>>& fields,
      const std::vector<double>& weights) override;
  std::vector<FreakSearchHit> search(const std::string& query, const FreakSearchOptions& options) override;
  void cancel() override;
  void dispose() override;
  void setThreadCount(double threads) override;
  double threadCount() override;
  std::string deviceModel() override;
  std::string buildConfiguration() override;

 private:
  std::shared_ptr<freak::Index> acquireIndex();
  std::mutex lifecycle_;
  std::shared_ptr<freak::Index> index_ = std::make_shared<freak::Index>();
  bool configuration_locked_ = false;
  freak::NormalizeOptions normalize_options_;
  freak::SearchOptions search_options_;
};

}  // namespace margelo::nitro::freaksearch
