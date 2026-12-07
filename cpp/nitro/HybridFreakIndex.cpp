#include "HybridFreakIndex.hpp"

#include "bridge_options.hpp"

#include <memory>
#include <string>
#include <utility>

#if defined(__ANDROID__)
#include <sys/system_properties.h>
#endif
#if defined(__APPLE__)
#include <sys/utsname.h>
#endif

namespace margelo::nitro::freaksearch {

void HybridFreakIndex::loadHybridMethods() {
  HybridFreakIndexSpec::loadHybridMethods();
  registerHybrids(this, [](Prototype& prototype) {
    prototype.registerHybridMethod("beginDocumentReplacement", &HybridFreakIndex::beginDocumentReplacement);
    prototype.registerHybridMethod("appendDocumentReplacement", &HybridFreakIndex::appendDocumentReplacement);
    prototype.registerHybridMethod("finishDocumentReplacement", &HybridFreakIndex::finishDocumentReplacement);
  });
}

void HybridFreakIndex::beginDocumentReplacement(double recordCount, double fieldCount) {
  const auto records = projection_size_from_js(recordCount);
  const auto fields = projection_size_from_js(fieldCount);
  std::lock_guard lock(lifecycle_);
  if (!index_) throw std::runtime_error("Index has been disposed");
  if (build_mode_ != BuildMode::Fresh) throw std::logic_error("Expected a fresh projection candidate");
  staged_documents_ = std::make_unique<StagedDocuments>(records, fields);
  build_mode_ = BuildMode::Staged;
  configuration_locked_ = true;
}

void HybridFreakIndex::appendDocumentReplacement(double column, double offset, std::vector<std::string> values) {
  std::lock_guard lock(lifecycle_);
  if (!staged_documents_) throw std::logic_error("Projection is not accepting chunks");
  staged_documents_->append(projection_size_from_js(column), projection_size_from_js(offset), std::move(values));
}

void HybridFreakIndex::finishDocumentReplacement(const std::vector<double>& weights) {
  std::unique_ptr<StagedDocuments> documents;
  freak::NormalizeOptions normalize_options;
  {
    std::lock_guard lock(lifecycle_);
    if (!staged_documents_) throw std::logic_error("Projection is not ready to build");
    documents = std::move(staged_documents_);
    normalize_options = normalize_options_;
  }
  publishSnapshot(std::move(*documents).build(weights, normalize_options));
}

std::shared_ptr<freak::Index> HybridFreakIndex::acquireIndex() {
  std::lock_guard lock(lifecycle_);
  if (!index_) throw std::runtime_error("Index has been disposed");
  return index_;
}

void HybridFreakIndex::dispose() {
  std::shared_ptr<freak::Index> retired;
  std::unique_ptr<StagedDocuments> abandoned;
  {
    std::lock_guard lock(lifecycle_);
    retired = std::move(index_);
    abandoned = std::move(staged_documents_);
  }
  if (retired) retired->cancel();
}

void HybridFreakIndex::configure(const FreakIndexOptions& options) {
  const double threshold = ::freaksearch::threshold_from_js(options.threshold);
  const auto min_match_char_length = ::freaksearch::min_match_char_length_from_js(options.minMatchCharLength);
  std::lock_guard lock(lifecycle_);
  if (!index_) throw std::runtime_error("Index has been disposed");
  if (configuration_locked_) throw std::invalid_argument("configure must be called once before setDocuments");
  normalize_options_.is_case_sensitive = options.isCaseSensitive;
  normalize_options_.ignore_diacritics = options.ignoreDiacritics;
  search_options_.threshold = threshold;
  search_options_.ignore_location = options.ignoreLocation;
  search_options_.include_matches = options.includeMatches;
  search_options_.min_match_char_length = min_match_char_length;
  search_options_.query_mode = options.queryMode == QueryMode::ALLTERMS ? freak::QueryMode::AllTerms : freak::QueryMode::Whole;
  configuration_locked_ = true;
}

void HybridFreakIndex::setDocuments(
    const std::vector<std::string>& ids,
    const std::vector<std::vector<std::string>>& fields,
    const std::vector<double>& weights) {
  freak::NormalizeOptions normalize_options;
  {
    std::lock_guard lock(lifecycle_);
    if (!index_) throw std::runtime_error("Index has been disposed");
    if (build_mode_ == BuildMode::Staged) throw std::logic_error("Cannot set documents on a staged candidate");
    build_mode_ = BuildMode::Direct;
    configuration_locked_ = true;
    normalize_options = normalize_options_;
  }
  publishSnapshot(build_document_snapshot(ids, fields, weights, normalize_options));
}

void HybridFreakIndex::publishSnapshot(std::shared_ptr<const freak::Snapshot> snapshot) {
  std::lock_guard lock(lifecycle_);
  if (!index_) throw std::runtime_error("Index has been disposed");
  index_->set_snapshot(std::move(snapshot));
  build_mode_ = BuildMode::Direct;
}

std::vector<FreakSearchHit> HybridFreakIndex::search(const std::string& query, const FreakSearchOptions& options) {
  const auto limit = ::freaksearch::limit_from_js(options.limit);
  std::shared_ptr<freak::Index> index;
  freak::SearchOptions search_options;
  {
    std::lock_guard lock(lifecycle_);
    if (!index_) throw std::runtime_error("Index has been disposed");
    // An unconfigured index has no snapshot. Starting a build freezes its defaults.
    if (!configuration_locked_) return {};
    index = index_;
    search_options = search_options_;
  }
  search_options.limit = limit;
  search_options.max_score = options.maxScore;

  // `search_cancellable` takes the next generation, so a concurrent `cancel()` can abort this scan.
  const freak::SearchResult found = index->search_cancellable(query, search_options);
  if (!found.completed()) return {};
  const std::vector<freak::SearchHit>& hits = found.hits;
  std::vector<FreakSearchHit> result;
  result.reserve(hits.size());
  for (const freak::SearchHit& hit : hits) {
    std::vector<FreakFieldMatch> matches;
    matches.reserve(hit.matches.size());
    for (const freak::FieldMatch& match : hit.matches) {
      std::vector<FreakMatchRange> indices;
      indices.reserve(match.indices.size());
      for (const freak::MatchRange& range : match.indices) {
        indices.emplace_back(static_cast<double>(range.start), static_cast<double>(range.end));
      }
      matches.emplace_back(match.key, std::move(indices));
    }
    result.emplace_back(hit.id, hit.score, std::move(matches));
  }
  return result;
}

void HybridFreakIndex::cancel() {
  acquireIndex()->cancel();
}

void HybridFreakIndex::setThreadCount(double threads) {
  std::lock_guard lock(lifecycle_);
  if (!index_) throw std::runtime_error("Index has been disposed");
  if (build_mode_ == BuildMode::Staged) throw std::invalid_argument("setThreadCount must be called before staging documents");
  if (index_->snapshot()) throw std::invalid_argument("setThreadCount must be called before setDocuments");
  index_ = std::make_shared<freak::Index>(::freaksearch::thread_count_from_js(threads));
}

double HybridFreakIndex::threadCount() {
  return static_cast<double>(acquireIndex()->thread_count());
}

std::string HybridFreakIndex::deviceModel() {
#if defined(__ANDROID__)
  char value[PROP_VALUE_MAX] = {};
  if (__system_property_get("ro.product.model", value) <= 0) return "unknown";
  return value;
#elif defined(__APPLE__)
  utsname name{};
  if (uname(&name) != 0 || name.machine[0] == '\0') return "unknown";
  return name.machine;
#else
  return "unknown";
#endif
}

// Native compile only. The report also stores JS `__DEV__`, which can disagree.
// Xcode Debug defines DEBUG. CMake Release defines NDEBUG. Xcode Release defines neither.
std::string HybridFreakIndex::buildConfiguration() {
#if defined(DEBUG)
  return "Debug";
#elif defined(NDEBUG) || defined(__APPLE__)
  return "Release";
#else
  return "Debug";
#endif
}

}  // namespace margelo::nitro::freaksearch
