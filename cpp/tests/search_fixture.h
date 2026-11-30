#pragma once

#include "bitap_fixture.h"

#include <freak/search.h>
#include <freak/snapshot.h>

#include <cstddef>
#include <cstdint>
#include <fstream>
#include <map>
#include <memory>
#include <string>
#include <tuple>
#include <vector>

namespace freak_test {

inline nlohmann::json load_search_fixture() {
  std::ifstream file(std::string(FREAK_FIXTURES_DIR) + "/search.json", std::ios::binary);
  REQUIRE(file.good());
  return nlohmann::json::parse(file);
}

struct CorpusColumns {
  std::vector<freak::KeySpec> keys;
  std::vector<std::string> ids;
  std::vector<std::vector<std::string>> columns;
};

inline double mulberry32_next(std::uint32_t& state) noexcept {
  std::uint32_t t = (state += 0x6D2B79F5u);
  t = (t ^ (t >> 15)) * (t | 1u);
  t ^= t + ((t ^ (t >> 7)) * (t | 61u));
  return static_cast<double>(t ^ (t >> 14)) / 4294967296.0;
}

inline CorpusColumns materialize_corpus(const nlohmann::json& corpus) {
  CorpusColumns out;
  for (const auto& k : corpus.at("keys")) {
    out.keys.push_back({k.at("name").get<std::string>(), k.at("weight").get<double>()});
  }
  out.columns.resize(out.keys.size());

  const std::string& kind = corpus.at("kind").get_ref<const std::string&>();
  if (kind == "inline") {
    const auto& docs = corpus.at("documents");
    out.ids.reserve(docs.size());
    for (auto& col : out.columns) col.reserve(docs.size());
    for (const auto& doc : docs) {
      out.ids.push_back(doc.at("id").get<std::string>());
      for (std::size_t k = 0; k < out.keys.size(); ++k) {
        out.columns[k].push_back(doc.value(out.keys[k].name, std::string{}));
      }
    }
    return out;
  }

  REQUIRE(kind == "generated");
  const auto& gen = corpus.at("generator");
  REQUIRE(gen.at("algorithm").get<std::string>() == "mulberry32");
  REQUIRE(out.keys.size() == 2u);
  const std::size_t count = gen.at("count").get<std::size_t>();
  const auto& first = gen.at("first");
  const auto& last = gen.at("last");
  std::uint32_t rng = gen.at("seed").get<std::uint32_t>();

  out.ids.reserve(count);
  out.columns[0].reserve(count);
  out.columns[1].reserve(count);
  for (std::size_t i = 0; i < count; ++i) {
    const auto& f = first[static_cast<std::size_t>(mulberry32_next(rng) * static_cast<double>(first.size()))];
    const auto& l = last[static_cast<std::size_t>(mulberry32_next(rng) * static_cast<double>(last.size()))];
    out.ids.push_back(std::to_string(i + 1u));
    out.columns[0].push_back(
        f.at("name").get_ref<const std::string&>() + " " + l.at("name").get_ref<const std::string&>());
    out.columns[1].push_back(
        f.at("slug").get_ref<const std::string&>() + "." +
        l.at("slug").get_ref<const std::string&>() + std::to_string(i) + "@example.com");
  }

  for (const auto& s : corpus.at("sample")) {
    const std::size_t idx = s.at("index").get<std::size_t>();
    const auto& doc = s.at("document");
    REQUIRE(idx < count);
    REQUIRE(out.ids[idx] == doc.at("id").get_ref<const std::string&>());
    REQUIRE(out.columns[0][idx] == doc.at("name").get_ref<const std::string&>());
    REQUIRE(out.columns[1][idx] == doc.at("email").get_ref<const std::string&>());
  }
  return out;
}

inline freak::SearchOptions search_options_from_fixture(
    const nlohmann::json& options, const nlohmann::json& search_options) {
  freak::SearchOptions out;
  out.location = options.at("location").get<std::uint32_t>();
  out.threshold = options.at("threshold").get<double>();
  out.distance = options.at("distance").get<std::uint32_t>();
  out.ignore_location = options.at("ignoreLocation").get<bool>();
  out.find_all_matches = options.at("findAllMatches").get<bool>();
  out.min_match_char_length = options.at("minMatchCharLength").get<std::uint32_t>();
  out.include_matches = options.at("includeMatches").get<bool>();
  if (search_options.contains("limit")) out.limit = search_options.at("limit").get<std::size_t>();
  if (search_options.contains("maxScore")) {
    out.max_score = search_options.at("maxScore").get<double>();
  }
  return out;
}

class SnapshotFixtureCache {
 public:
  explicit SnapshotFixtureCache(const nlohmann::json& corpora) : corpora_(corpora) {}

  std::shared_ptr<const freak::Snapshot> get(const std::string& id, freak::NormalizeOptions norm) {
    const Key key{id, norm.is_case_sensitive, norm.ignore_diacritics};
    if (const auto it = snapshots_.find(key); it != snapshots_.end()) return it->second;
    auto col_it = columns_.find(id);
    if (col_it == columns_.end()) {
      col_it = columns_.emplace(id, materialize_corpus(corpora_.at(id))).first;
    }
    const CorpusColumns& cols = col_it->second;
    return snapshots_.emplace(key, freak::build_snapshot(cols.ids, cols.keys, cols.columns, norm)).first->second;
  }

 private:
  using Key = std::tuple<std::string, bool, bool>;
  const nlohmann::json& corpora_;
  std::map<std::string, CorpusColumns> columns_;
  std::map<Key, std::shared_ptr<const freak::Snapshot>> snapshots_;
};

}  // namespace freak_test
