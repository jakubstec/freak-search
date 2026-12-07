#pragma once

#include "HybridFreakIndexSpec.hpp"
#include "staged_documents.hpp"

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
  void loadHybridMethods() override;
  void beginDocumentReplacement(double recordCount, double fieldCount);
  void appendDocumentReplacement(double column, double offset, std::vector<std::string> values);
  void finishDocumentReplacement(const std::vector<double>& weights);
  void publishSnapshot(std::shared_ptr<const freak::Snapshot> snapshot);
  std::shared_ptr<freak::Index> acquireIndex();

  enum class BuildMode { Fresh, Direct, Staged };
  std::mutex lifecycle_;
  std::shared_ptr<freak::Index> index_ = std::make_shared<freak::Index>();
  BuildMode build_mode_ = BuildMode::Fresh;
  std::unique_ptr<StagedDocuments> staged_documents_;
  bool configuration_locked_ = false;
  freak::NormalizeOptions normalize_options_;
  freak::SearchOptions search_options_;
};

}  // namespace margelo::nitro::freaksearch
