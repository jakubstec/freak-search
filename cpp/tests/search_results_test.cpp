#include "search_fixture.h"

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <limits>
#include <string>
#include <string_view>
#include <vector>

namespace {

using Cols = std::vector<std::vector<std::string>>;
using Keys = std::vector<freak::KeySpec>;
using freak_test::SnapshotFixtureCache;
using freak_test::load_search_fixture;
using freak_test::normalize_from_fixture;
using freak_test::search_options_from_fixture;

std::vector<freak::MatchRange> ranges_from_json(const nlohmann::json& indices) {
  std::vector<freak::MatchRange> out;
  out.reserve(indices.size());
  for (const auto& r : indices) {
    out.push_back({r.at(0).get<std::uint32_t>(), r.at(1).get<std::uint32_t>()});
  }
  return out;
}

void check_score_near(double actual, double expected) {
  CHECK(actual == doctest::Approx(expected).epsilon(1e-12));
  if (expected > 0.0) CHECK(actual == doctest::Approx(expected).epsilon(1e-12).scale(0.0));
}

const freak::SnapshotField* find_snapshot_field(
    const freak::Snapshot& snap, std::uint32_t record_index, std::string_view key_name) {
  const auto it = std::lower_bound(
      snap.fields.begin(),
      snap.fields.end(),
      record_index,
      [](const freak::SnapshotField& f, std::uint32_t rec) { return f.record_index < rec; });
  for (auto cur = it; cur != snap.fields.end() && cur->record_index == record_index; ++cur) {
    if (snap.keys[cur->key_index].name == key_name) return &(*cur);
  }
  return nullptr;
}

std::u16string utf16_slice(std::string_view original_utf8, freak::MatchRange range) {
  const std::u16string raw = freak::normalize_utf8(original_utf8, {true, false});
  REQUIRE(range.start <= range.end);
  REQUIRE(range.end < raw.size());
  return raw.substr(range.start, range.end - range.start + 1u);
}

void check_prefix_identical(
    const std::vector<freak::SearchHit>& actual,
    const std::vector<freak::SearchHit>& full,
    std::size_t expected_size) {
  REQUIRE(actual.size() == expected_size);
  for (std::size_t i = 0; i < expected_size; ++i) CHECK(actual[i] == full[i]);
}

}  // namespace

TEST_CASE("search matches all search.json fixtures including empty queries, maxScore, and ranges") {
  const auto root = load_search_fixture();
  SnapshotFixtureCache cache(root.at("corpora"));
  freak::SearchScratch scratch;

  std::size_t checked_cases = 0;
  std::size_t checked_blank = 0;
  std::size_t checked_max_score = 0;
  std::size_t checked_identity_fields = 0;
  std::size_t checked_mapped_fields = 0;

  for (const auto& entry : root.at("cases")) {
    const std::string& case_id = entry.at("id").get_ref<const std::string&>();
    const std::string& corpus_id = entry.at("corpus").get_ref<const std::string&>();
    const std::string& query = entry.at("query").get_ref<const std::string&>();
    const auto& search_opts_json = entry.at("searchOptions");
    INFO("case=" << case_id);

    const auto snap = cache.get(corpus_id, normalize_from_fixture(entry.at("options")));
    const auto opts = search_options_from_fixture(entry.at("options"), search_opts_json);
    const auto actual = freak::search(*snap, query, opts, scratch);
    const auto& expected = entry.at("expected");
    const bool blank_query = freak::is_blank_utf8(query);

    REQUIRE(actual.size() == expected.size());
    for (std::size_t i = 0; i < expected.size(); ++i) {
      INFO("rank=" << i);
      CHECK(actual[i].record_index == expected[i].at("position").get<std::uint32_t>());
      CHECK(actual[i].id == expected[i].at("id").get_ref<const std::string&>());

      if (blank_query) {
        CHECK(actual[i].score == 0.0);
        CHECK(actual[i].matches.empty());
        CHECK_FALSE(expected[i].contains("score"));
        CHECK_FALSE(expected[i].contains("matches"));
        continue;
      }

      check_score_near(actual[i].score, expected[i].at("score").get<double>());
      if (!opts.include_matches) {
        CHECK(actual[i].matches.empty());
        CHECK_FALSE(expected[i].contains("matches"));
        continue;
      }

      REQUIRE(expected[i].contains("matches"));
      const auto& exp_matches = expected[i].at("matches");
      REQUIRE(actual[i].matches.size() == exp_matches.size());
      for (std::size_t m = 0; m < exp_matches.size(); ++m) {
        const auto& act_match = actual[i].matches[m];
        const std::string& exp_key = exp_matches[m].at("key").get_ref<const std::string&>();
        CHECK(act_match.key == exp_key);
        REQUIRE_FALSE(act_match.indices.empty());

        const auto* field = find_snapshot_field(*snap, actual[i].record_index, act_match.key);
        REQUIRE(field != nullptr);
        for (std::size_t r = 0; r < act_match.indices.size(); ++r) {
          CHECK(act_match.indices[r].start <= act_match.indices[r].end);
          CHECK(act_match.indices[r].end < field->source_utf16_length);
          if (r > 0u) CHECK(act_match.indices[r].start > act_match.indices[r - 1u].end + 1u);
        }

        if (!field->has_index_map()) {
          CHECK(act_match.indices == ranges_from_json(exp_matches[m].at("indices")));
          ++checked_identity_fields;
        } else {
          ++checked_mapped_fields;
        }
      }
    }

    ++checked_cases;
    if (blank_query) ++checked_blank;
    if (search_opts_json.contains("maxScore")) ++checked_max_score;
  }

  CHECK(checked_cases == root.at("cases").size());
  CHECK(checked_cases == 81u);
  CHECK(checked_blank == 12u);
  CHECK(checked_max_score == 10u);
  CHECK(checked_identity_fields > 0u);
  CHECK(checked_mapped_fields > 0u);
}

TEST_CASE("search remaps match ranges to original UTF-16 code units") {
  const std::string strasse_muller = "Stra\xC3\x9F" "e M\xC3\xBCller";
  const std::string nfd_jose_garcia = "Jose\xCC\x81 Garci\xCC\x81" "a";
  const std::string nfd_jose = "Jose\xCC\x81";
  const std::string net_equal = "Jose\xCC\x81 Stra\xC3\x9F" "e";
  const std::string strasse_icon = "Stra\xC3\x9F" "e \xF0\x9F\x94\x8D";

  const Keys keys = {{"name", 1.0}, {"email", 0.5}};
  const auto snap = freak::build_snapshot(
      {"sm", "nfd", "nfd-whole", "net-eq", "icon"},
      keys,
      Cols{{strasse_muller, nfd_jose_garcia, nfd_jose, net_equal, strasse_icon},
           {"muller@berlin.de", "garcia@madrid.es", "", "net@berlin.de", "icon@berlin.de"}});

  // fuse returns normalized `[[8, 13]]` ("üller"); original string indices cover "Müller" `[7, 12]`.
  const auto muller_hits = freak::search(*snap, "muller");
  REQUIRE(muller_hits.size() == 1u);
  REQUIRE(muller_hits[0].matches.size() == 2u);
  CHECK(muller_hits[0].matches[0] == freak::FieldMatch{"name", {{7u, 12u}}});
  CHECK(utf16_slice(strasse_muller, muller_hits[0].matches[0].indices[0]) == u"M\u00FCller");
  CHECK(muller_hits[0].matches[1] == freak::FieldMatch{"email", {{0u, 5u}}});

  const auto strasse_hits = freak::search(*snap, "stra\xC3\x9F" "e", {.threshold = 0.2});
  REQUIRE(strasse_hits.size() == 3u);
  CHECK(strasse_hits[0].id == "sm");
  CHECK(strasse_hits[0].matches == std::vector<freak::FieldMatch>{{"name", {{0u, 5u}}}});
  CHECK(utf16_slice(strasse_muller, strasse_hits[0].matches[0].indices[0]) == u"Stra\u00DFe");
  // Net UTF-16 length is 12 both before and after folding, yet internal indices shift by -1 then +1.
  CHECK(strasse_hits[1].id == "net-eq");
  CHECK(strasse_hits[1].matches == std::vector<freak::FieldMatch>{{"name", {{6u, 11u}}}});
  CHECK(utf16_slice(net_equal, strasse_hits[1].matches[0].indices[0]) == u"Stra\u00DFe");

  const auto garcia_hits = freak::search(*snap, "garcia", {.threshold = 0.2});
  REQUIRE(garcia_hits.size() == 1u);
  CHECK(garcia_hits[0].matches[0] == freak::FieldMatch{"name", {{6u, 12u}}});
  CHECK(utf16_slice(nfd_jose_garcia, garcia_hits[0].matches[0].indices[0]) == u"Garci\u0301a");

  const auto jose_hits = freak::search(*snap, "jose", {.threshold = 0.2});
  REQUIRE(jose_hits.size() == 3u);
  CHECK(jose_hits[0].id == "nfd-whole");
  CHECK(jose_hits[0].matches == std::vector<freak::FieldMatch>{{"name", {{0u, 4u}}}});
  CHECK(utf16_slice(nfd_jose, jose_hits[0].matches[0].indices[0]) == u"Jose\u0301");
  CHECK(jose_hits[1].id == "nfd");
  CHECK(jose_hits[1].matches == std::vector<freak::FieldMatch>{{"name", {{0u, 4u}}}});
  CHECK(jose_hits[2].id == "net-eq");
  CHECK(jose_hits[2].matches == std::vector<freak::FieldMatch>{{"name", {{0u, 4u}}}});

  // Partial `1 -> 2` matches on either half of `ß -> ss` still cover `ß`, including trailing NFD marks.
  const auto partial_eszett = freak::search(*snap, "tras", {.threshold = 0.1});
  REQUIRE_FALSE(partial_eszett.empty());
  CHECK(partial_eszett[0].matches[0].indices[0] == freak::MatchRange{1u, 4u});
  CHECK(utf16_slice(strasse_muller, partial_eszett[0].matches[0].indices[0]) == u"tra\u00DF");

  const std::string eszett_nfd = "Stra\xC3\x9F\xCC\x81" "e";
  const auto eszett_snap =
      freak::build_snapshot({"s", "sn"}, Keys{{"name", 1.0}}, Cols{{"Stra\xC3\x9F" "e", eszett_nfd}});
  const auto second_half = freak::search(*eszett_snap, "se", {.threshold = 0.1});
  REQUIRE(second_half.size() == 2u);
  CHECK(second_half[0].matches == std::vector<freak::FieldMatch>{{"name", {{4u, 5u}}}});
  CHECK(utf16_slice("Stra\xC3\x9F" "e", second_half[0].matches[0].indices[0]) == u"\u00DFe");
  CHECK(second_half[1].matches == std::vector<freak::FieldMatch>{{"name", {{4u, 6u}}}});
  CHECK(utf16_slice(eszett_nfd, second_half[1].matches[0].indices[0]) == u"\u00DF\u0301e");
  const auto eszett_mark = freak::search(*eszett_snap, "tras", {.threshold = 0.1});
  REQUIRE(eszett_mark.size() == 2u);
  CHECK(eszett_mark[1].matches == std::vector<freak::FieldMatch>{{"name", {{1u, 5u}}}});
  CHECK(utf16_slice(eszett_nfd, eszett_mark[1].matches[0].indices[0]) == u"tra\u00DF\u0301");

  const std::string split_eszett = std::string(31u, 'a') + "\xC3\x9F" + std::string(32u, 'b');
  const std::string split_query = std::string(31u, 'a') + "s" + std::string(32u, 'b');
  const auto one_key = freak::build_snapshot({"s"}, Keys{{"name", 1.0}}, Cols{{split_eszett}});
  const auto coalesced = freak::search(*one_key, split_query, {.threshold = 0.2});
  REQUIRE(coalesced.size() == 1u);
  CHECK(coalesced[0].matches == std::vector<freak::FieldMatch>{{"name", {{0u, 63u}}}});

  const auto icon_hits = freak::search(*snap, "\xF0\x9F\x94\x8D", {.threshold = 0.2});
  REQUIRE(icon_hits.size() == 1u);
  CHECK(icon_hits[0].matches == std::vector<freak::FieldMatch>{{"name", {{7u, 8u}}}});
  CHECK(utf16_slice(strasse_icon, icon_hits[0].matches[0].indices[0]) == u"\U0001F50D");
}

TEST_CASE("top-K max-heap matches full sort on contacts_40k and equal-score ties") {
  const auto root = load_search_fixture();
  SnapshotFixtureCache cache(root.at("corpora"));
  const auto snap_40k = cache.get("contacts_40k", {});
  freak::SearchScratch scratch;

  std::size_t queries_checked = 0;
  for (const auto& entry : root.at("cases")) {
    if (entry.at("corpus").get_ref<const std::string&>() != "contacts_40k") continue;
    const std::string& query = entry.at("query").get_ref<const std::string&>();
    if (freak::is_blank_utf8(query) || entry.at("searchOptions").contains("maxScore")) continue;
    INFO("query=" << query);

    const auto full = freak::search(*snap_40k, query, {}, scratch);
    for (std::size_t k : {std::size_t{1}, std::size_t{2}, std::size_t{5}, std::size_t{20}, std::size_t{64}}) {
      INFO("limit=" << k);
      const auto top_k = freak::search(*snap_40k, query, {.limit = k}, scratch);
      check_prefix_identical(top_k, full, std::min(k, full.size()));
    }
    ++queries_checked;
  }
  CHECK(queries_checked == 11u);

  // Mix worse, equal, and better scores across tree depths so every heap sift branch is exercised.
  std::vector<std::string> ids;
  std::vector<std::string> names;
  for (int i = 0; i < 16; ++i) {
    ids.push_back("r" + std::to_string(i));
    names.push_back((i % 5 == 4) ? "Jon Snow" : ((i % 3 == 0) ? "Johannes Berg" : "John Smith"));
  }
  const auto tie_snap = freak::build_snapshot(ids, Keys{{"name", 1.0}}, Cols{names});
  const auto tie_full = freak::search(*tie_snap, "jhon", {}, scratch);
  REQUIRE(tie_full.size() == 16u);
  for (std::size_t k = 1u; k <= 17u; ++k) {
    const auto top_k = freak::search(*tie_snap, "jhon", {.limit = k}, scratch);
    check_prefix_identical(top_k, tie_full, std::min(k, tie_full.size()));
  }
  const auto huge_limit =
      freak::search(*tie_snap, "jhon", {.limit = std::numeric_limits<std::size_t>::max()}, scratch);
  check_prefix_identical(huge_limit, tie_full, tie_full.size());
}

TEST_CASE("search handles maxScore edge values and blank queries on all-blank corpora") {
  const Keys keys = {{"name", 1.0}, {"email", 0.5}};
  const auto all_blank = freak::build_snapshot({"b0", "b1"}, keys, Cols{{"   ", "\xCC\x81"}, {"", "\t"}});
  REQUIRE(all_blank->field_count() == 0u);

  CHECK(
      freak::search(*all_blank, " \t\n") ==
      std::vector<freak::SearchHit>{{0u, "b0", 0.0, {}}, {1u, "b1", 0.0, {}}});
  CHECK(freak::search(*all_blank, "", {.limit = 1u}).size() == 1u);
  CHECK(freak::search(*all_blank, "", {.limit = 1u, .max_score = -1.0}).size() == 1u);
  CHECK(
      freak::search(*all_blank, " ", {.limit = 1u, .max_score = std::numeric_limits<double>::quiet_NaN()})
          .size() == 1u);
  CHECK(freak::search(*all_blank, "john").empty());

  const auto snap = freak::build_snapshot({"1", "2"}, Keys{{"name", 1.0}}, Cols{{"john", "jon"}});
  CHECK(freak::search(*snap, "john", {.max_score = -0.001}).empty());
  CHECK(freak::search(*snap, "john", {.max_score = std::numeric_limits<double>::quiet_NaN()}).empty());
  CHECK(freak::search(*snap, "john", {.max_score = std::numeric_limits<double>::infinity()}).size() == 2u);
  CHECK(freak::search(*snap, "john", {.include_matches = false, .max_score = DBL_EPSILON}).size() == 1u);
}
