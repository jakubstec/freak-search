#include "search_fixture.h"

#include <cfloat>
#include <cmath>
#include <string>
#include <vector>

namespace {

using freak_test::SnapshotFixtureCache;
using freak_test::load_search_fixture;
using freak_test::normalize_from_fixture;
using freak_test::search_options_from_fixture;

void check_score_near(double actual, double expected) {
  CHECK(actual == doctest::Approx(expected).epsilon(1e-12));
  if (expected > 0.0) CHECK(actual == doctest::Approx(expected).epsilon(1e-12).scale(0.0));
}

}  // namespace

TEST_CASE("search matches fuse.js 7.5.0 order and score across search.json fixtures") {
  const auto root = load_search_fixture();
  SnapshotFixtureCache cache(root.at("corpora"));
  freak::SearchScratch scratch;

  std::size_t checked_cases = 0;
  std::size_t checked_40k = 0;

  for (const auto& entry : root.at("cases")) {
    const std::string& query = entry.at("query").get_ref<const std::string&>();
    const auto& search_opts_json = entry.at("searchOptions");
    if (freak::is_blank_utf8(query) || search_opts_json.contains("maxScore")) continue;

    const std::string& case_id = entry.at("id").get_ref<const std::string&>();
    const std::string& corpus_id = entry.at("corpus").get_ref<const std::string&>();
    INFO("case=" << case_id);

    const auto snap = cache.get(corpus_id, normalize_from_fixture(entry.at("options")));
    const auto opts = search_options_from_fixture(entry.at("options"), search_opts_json);
    const auto actual = freak::search(*snap, query, opts, scratch);
    const auto& expected = entry.at("expected");

    REQUIRE(actual.size() == expected.size());
    for (std::size_t i = 0; i < expected.size(); ++i) {
      INFO("rank=" << i);
      CHECK(actual[i].record_index == expected[i].at("position").get<std::uint32_t>());
      CHECK(actual[i].id == expected[i].at("id").get_ref<const std::string&>());
      check_score_near(actual[i].score, expected[i].at("score").get<double>());
    }
    ++checked_cases;
    if (corpus_id == "contacts_40k") ++checked_40k;
  }

  CHECK(checked_cases == 61u);
  CHECK(checked_40k == 11u);
}

TEST_CASE("search breaks equal-score ties by input position rather than string id") {
  using Cols = std::vector<std::vector<std::string>>;
  const std::vector<freak::KeySpec> keys = {{"name", 1.0}, {"email", 0.5}};
  const auto snap = freak::build_snapshot(
      {"10", "9", "2", "100"},
      keys,
      Cols{{"John Smith", "John Smith", "John Smith", "Jon Snow"},
           {"john@x.com", "john@x.com", "john@x.com", "js@night.org"}});

  const auto hits = freak::search(*snap, "jhon");
  REQUIRE(hits.size() == 4u);
  CHECK(hits[0].record_index == 3u);
  CHECK(hits[0].id == "100");
  check_score_near(hits[0].score, 0.41293883246786006);
  CHECK(hits[1].record_index == 0u);
  CHECK(hits[1].id == "10");
  CHECK(hits[2].record_index == 1u);
  CHECK(hits[2].id == "9");
  CHECK(hits[3].record_index == 2u);
  CHECK(hits[3].id == "2");
  CHECK(hits[1].score == hits[2].score);
  CHECK(hits[2].score == hits[3].score);

  const auto sliced = freak::search(*snap, "jhon", {.limit = 2u});
  REQUIRE(sliced.size() == 2u);
  CHECK(sliced[0].id == "100");
  CHECK(sliced[1].id == "10");
}

TEST_CASE("search substitutes DBL_EPSILON for zero field score and handles boundary cases") {
  using Cols = std::vector<std::vector<std::string>>;
  const std::vector<freak::KeySpec> keys = {{"name", 1.0}, {"email", 0.5}};
  const auto snap = freak::build_snapshot(
      {"1", "blank", "2"},
      keys,
      Cols{{"John Smith", "   ", "Alan  Kulp"}, {"john@x.com", "", "alan@x.com"}});

  freak::SearchScratch scratch;
  const auto both = freak::search(*snap, "John Smith", {}, scratch);
  REQUIRE(both.size() == 1u);
  CHECK(both[0].record_index == 0u);
  const double name_factor = std::pow(DBL_EPSILON, (2.0 / 3.0) * 0.707);
  check_score_near(both[0].score, name_factor * std::pow(0.6, 1.0 / 3.0));

  const auto name_only = freak::search(*snap, "John Smith", {.threshold = 0.3}, scratch);
  REQUIRE(name_only.size() == 1u);
  check_score_near(name_only[0].score, name_factor);

  // Record index 1 had only blank fields, so "Alan  Kulp" keeps record_index 2.
  const auto after_blank = freak::search(*snap, "kulp", {.threshold = 0.3}, scratch);
  REQUIRE(after_blank.size() == 1u);
  CHECK(after_blank[0].record_index == 2u);
  CHECK(after_blank[0].id == "2");

  // Reusing scratch on a smaller 1-field snapshot and a score=1.0 match must not leak stale state.
  const std::vector<freak::KeySpec> one_key = {{"name", 1.0}};
  const auto one_snap = freak::build_snapshot({"s1"}, one_key, Cols{{"az"}});
  const auto one_exact = freak::search(*one_snap, "az", {}, scratch);
  REQUIRE(one_exact.size() == 1u);
  check_score_near(one_exact[0].score, DBL_EPSILON);
  const auto one_hits = freak::search(
      *one_snap, "a", {.location = 1u, .threshold = 1.0, .distance = 0u, .ignore_location = false}, scratch);
  REQUIRE(one_hits.size() == 1u);
  check_score_near(one_hits[0].score, 1.0);
  CHECK(freak::search(*one_snap, "zzz", {}, scratch).empty());

  const auto tail_key_snap = freak::build_snapshot({"e1"}, keys, Cols{{""}, {"solo@x.com"}});
  const auto tail_hits = freak::search(*tail_key_snap, "solo@x.com", {}, scratch);
  REQUIRE(tail_hits.size() == 1u);
  check_score_near(tail_hits[0].score, std::pow(DBL_EPSILON, 1.0 / 3.0));

  CHECK(freak::search(*snap, "john", {.limit = 0u}, scratch).empty());
  CHECK(freak::search(*snap, "John Smith", {.limit = 100u}, scratch).size() == 1u);
  CHECK(freak::search(*freak::build_snapshot({"b1"}, keys, Cols{{""}, {"\t"}}), "john").empty());
  CHECK(freak::search(*snap, "").size() == 3u);
  CHECK(freak::search(*snap, "  \t\n", {.limit = 2u}).size() == 2u);
  CHECK(freak::search(*snap, "\xCC\x81").empty());
}
