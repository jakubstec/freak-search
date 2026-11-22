#pragma once

#include <HybridFrqIndexSpec.hpp>
#include <memory>

#include "index.hpp"

namespace margelo::nitro::frqsearch {

class HybridFrqIndex : public HybridFrqIndexSpec {
 public:
  HybridFrqIndex() : HybridObject(TAG), index_(1) {}

  void setThreadCount(double threads) override;
  double getThreadCount() override;
  double setDocuments(const std::vector<ContactDocument>& docs) override;
  SearchResult search(const std::string& query, SearchMode mode, double threshold,
                      double limit) override;
  double docCount() override;
  double byteSize() override;

 private:
  poc::Index index_;

  static poc::SearchMode to_native_mode(SearchMode mode);
};

}  // namespace margelo::nitro::frqsearch
