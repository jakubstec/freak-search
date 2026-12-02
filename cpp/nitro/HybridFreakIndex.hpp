#pragma once

#include "HybridFreakIndexSpec.hpp"

#include <freak/search.h>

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

 private:
  freak::Index index_;
};

}  // namespace margelo::nitro::freaksearch
