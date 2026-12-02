#include "HybridFreakIndex.hpp"

#include "bridge_options.hpp"

#include <string>
#include <utility>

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
  index_.set_documents(std::vector<std::string>(ids), keys, fields);
}

std::vector<FreakSearchHit> HybridFreakIndex::search(const std::string& query, const FreakSearchOptions& options) {
  freak::SearchOptions search_options;
  search_options.limit = ::freaksearch::limit_from_js(options.limit);
  if (options.maxScore.has_value()) search_options.max_score = *options.maxScore;

  // `search_cancellable` takes the next generation, so a concurrent `cancel()` can abort this scan.
  const freak::SearchResult found = index_.search_cancellable(query, search_options);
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
  index_.cancel();
}

}  // namespace margelo::nitro::freaksearch
