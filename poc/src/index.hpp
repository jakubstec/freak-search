#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include "bitap.hpp"
#include "exact.hpp"
#include "pool.hpp"
#include "snapshot.hpp"
#include "util.hpp"

namespace poc {

enum class SearchMode { Exact, Bitap };

struct SearchResult {
  std::vector<std::string> ids;
  std::vector<float> scores;
  double ingest_ms = 0.0;
  double search_ms = 0.0;
};

class Index {
 public:
  explicit Index(uint32_t thread_count = 1);

  double set_documents(const std::vector<Document>& docs);
  SearchResult search(const std::string& query, SearchMode mode, float threshold,
                      uint32_t limit, uint32_t thread_count_override = 0) const;

  size_t doc_count() const { return store_.doc_count(); }
  size_t byte_size() const { return store_.byte_size(); }

  void set_thread_count(uint32_t threads);
  uint32_t thread_count() const { return default_threads_; }

 private:
  SnapshotStore store_;
  ThreadPool pool_;
  uint32_t default_threads_;

  std::vector<Hit> search_fields(const Snapshot& snap, const std::vector<uint8_t>& query,
                                 SearchMode mode, float threshold, uint32_t limit,
                                 uint32_t threads) const;
};

}  // namespace poc
