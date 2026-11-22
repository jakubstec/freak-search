#include "HybridFrqIndex.hpp"

namespace margelo::nitro::frqsearch {

void HybridFrqIndex::setThreadCount(double threads) {
  index_.set_thread_count(static_cast<uint32_t>(threads > 0 ? threads : 1));
}

double HybridFrqIndex::getThreadCount() {
  return static_cast<double>(index_.thread_count());
}

double HybridFrqIndex::setDocuments(const std::vector<ContactDocument>& docs) {
  std::vector<poc::Document> native;
  native.reserve(docs.size());
  for (const ContactDocument& doc : docs) {
    native.push_back({doc.id, doc.name, doc.email});
  }
  return index_.set_documents(native);
}

SearchResult HybridFrqIndex::search(const std::string& query, SearchMode mode, double threshold,
                                    double limit) {
  const poc::SearchResult native =
      index_.search(query, to_native_mode(mode), static_cast<float>(threshold),
                    static_cast<uint32_t>(limit > 0 ? limit : 0), 0);

  SearchResult out;
  out.ids = native.ids;
  out.scores.reserve(native.scores.size());
  for (float score : native.scores) {
    out.scores.push_back(static_cast<double>(score));
  }
  out.searchMs = native.search_ms;
  return out;
}

double HybridFrqIndex::docCount() {
  return static_cast<double>(index_.doc_count());
}

double HybridFrqIndex::byteSize() {
  return static_cast<double>(index_.byte_size());
}

poc::SearchMode HybridFrqIndex::to_native_mode(SearchMode mode) {
  switch (mode) {
    case SearchMode::EXACT:
      return poc::SearchMode::Exact;
    case SearchMode::BITAP:
      return poc::SearchMode::Bitap;
  }
}

}  // namespace margelo::nitro::frqsearch
