#include "index.hpp"

#include <cmath>
#include <limits>
#include <mutex>
#include <unordered_map>

#include "bitap.hpp"
#include "bitap_core.hpp"
#include "normalize.hpp"

namespace poc {

Index::Index(uint32_t thread_count) : pool_(thread_count), default_threads_(thread_count) {}

void Index::set_thread_count(uint32_t threads) {
  default_threads_ = threads > 0 ? threads : 1;
}

double Index::set_documents(const std::vector<Document>& docs) {
  const auto start = Clock::now();
  store_.set_documents(docs);
  const auto end = Clock::now();
  return elapsed_ms(start, end);
}

std::vector<Hit> Index::search_fields(const Snapshot& snap, const std::vector<uint8_t>& query,
                                      SearchMode mode, float threshold, uint32_t limit,
                                      uint32_t threads) const {
  const uint32_t field_count = static_cast<uint32_t>(snap.field_count());
  if (field_count == 0) {
    return {};
  }

  std::unordered_map<uint32_t, std::vector<FieldMatchScore>> per_doc;
  std::mutex doc_mutex;

  BitapOptions bitap_opts;
  bitap_opts.threshold = threshold;
  bitap_opts.ignore_location = true;
  BitapSearcher bitap_searcher(query.data(), query.size(), bitap_opts);

  ThreadPool local_pool(threads);
  local_pool.parallel_for(field_count, [&](uint32_t fi) {
    const uint32_t off = snap.field_offsets[fi];
    const uint32_t len = snap.field_lengths[fi];
    const uint8_t* field = snap.blob.data() + off;
    const uint32_t doc_idx = snap.doc_indices[fi];

    if (mode == SearchMode::Exact) {
      if (!bytes_contains(field, len, query.data(), query.size())) {
        return;
      }
      std::lock_guard<std::mutex> lock(doc_mutex);
      per_doc[doc_idx].push_back({0.0f, snap.field_weights[fi], snap.field_norms[fi]});
      return;
    }

    const BitapResult result = bitap_searcher.search_in(field, len);
    if (!result.is_match) {
      return;
    }

    std::lock_guard<std::mutex> lock(doc_mutex);
    per_doc[doc_idx].push_back(
        {result.score, snap.field_weights[fi], snap.field_norms[fi]});
  });

  std::vector<Hit> hits;
  hits.reserve(per_doc.size());
  for (const auto& [doc_idx, matches] : per_doc) {
    hits.push_back({doc_idx, fuse_compute_score(matches)});
  }

  std::sort(hits.begin(), hits.end(),
            [](const Hit& a, const Hit& b) { return a.score < b.score; });

  if (limit > 0 && hits.size() > limit) {
    hits.resize(limit);
  }

  return hits;
}

SearchResult Index::search(const std::string& query, SearchMode mode, float threshold,
                           uint32_t limit, uint32_t thread_count_override) const {
  SearchResult result;
  const auto snap = store_.current();
  if (!snap || query.empty()) {
    return result;
  }

  std::vector<uint8_t> normalized_query;
  normalize_to_blob(query, normalized_query);

  const uint32_t threads =
      thread_count_override > 0 ? thread_count_override : default_threads_;

  const auto start = Clock::now();
  const auto hits =
      search_fields(*snap, normalized_query, mode, threshold, limit, threads);
  const auto end = Clock::now();
  result.search_ms = elapsed_ms(start, end);

  for (const Hit& hit : hits) {
    result.ids.push_back(snap->ids[hit.doc_index]);
    result.scores.push_back(hit.score);
  }

  return result;
}

}  // namespace poc
