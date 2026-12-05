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

void HybridFreakIndex::setDocuments(
    const std::vector<std::string>& ids,
    const std::vector<std::vector<std::string>>& fields,
    const std::vector<double>& weights) {
  // The columnar bridge has no key paths yet. Match keys are column indexes.
  std::vector<freak::KeySpec> keys;
  keys.reserve(weights.size());
  for (std::size_t key = 0; key < weights.size(); ++key) {
    keys.push_back({std::to_string(key), weights[key]});
  }
  index_->set_documents(std::vector<std::string>(ids), keys, fields);
  documents_loaded_ = true;
}

std::vector<FreakSearchHit> HybridFreakIndex::search(const std::string& query, const FreakSearchOptions& options) {
  freak::SearchOptions search_options;
  search_options.limit = ::freaksearch::limit_from_js(options.limit);
  if (options.maxScore.has_value()) search_options.max_score = *options.maxScore;

  // `search_cancellable` takes the next generation, so a concurrent `cancel()` can abort this scan.
  const freak::SearchResult found = index_->search_cancellable(query, search_options);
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
  index_->cancel();
}

void HybridFreakIndex::setThreadCount(double threads) {
  if (documents_loaded_) throw std::invalid_argument("setThreadCount must be called before setDocuments");
  index_ = std::make_unique<freak::Index>(::freaksearch::thread_count_from_js(threads));
}

double HybridFreakIndex::threadCount() {
  return static_cast<double>(index_->thread_count());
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
