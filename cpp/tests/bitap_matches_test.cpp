#include "bitap_fixture.h"

#include <string>
#include <vector>

namespace {

std::vector<freak::MatchRange> ranges_from_fixture(const nlohmann::json& expected) {
  std::vector<freak::MatchRange> out;
  if (!expected.contains("indices")) return out;
  for (const auto& range : expected.at("indices")) {
    out.push_back({range.at(0).get<std::uint32_t>(), range.at(1).get<std::uint32_t>()});
  }
  return out;
}

std::string format_ranges(std::span<const freak::MatchRange> ranges) {
  std::string out = "[";
  for (const auto& range : ranges) {
    out += "[" + std::to_string(range.start) + "," + std::to_string(range.end) + "]";
  }
  return out + "]";
}

}  // namespace

TEST_CASE("bitap matches agree with fuse on every fixture case, including ranges") {
  const auto root = freak_test::load_bitap_fixture();

  freak::BitapScratch scratch;
  int checked_with_ranges = 0;
  int checked_multi_chunk = 0;
  for (const auto& entry : root.at("cases")) {
    const auto& options = entry.at("options");
    const auto normalize_options = freak_test::normalize_from_fixture(options);
    const auto pattern = freak::normalize_utf8(entry.at("pattern").get<std::string>(), normalize_options);
    if (pattern.size() > 32u) ++checked_multi_chunk;

    const auto text = freak::normalize_utf8(entry.at("text").get<std::string>(), normalize_options);
    const auto& expected = entry.at("expected");
    const auto expected_ranges = ranges_from_fixture(expected);

    INFO("id=" << entry.at("id").get_ref<const std::string&>());
    const freak::BitapSearcher searcher(pattern, freak_test::options_from_fixture(options));
    const auto actual = searcher.search_in(text, scratch);

    CHECK(actual.is_match == expected.at("isMatch").get<bool>());
    CHECK(actual.score == doctest::Approx(expected.at("score").get<double>()).epsilon(1e-12));
    CHECK(format_ranges(actual.indices) == format_ranges(expected_ranges));

    if (options.at("includeMatches").get<bool>() || options.at("minMatchCharLength").get<int>() > 1) {
      ++checked_with_ranges;
    }
  }
  CHECK(checked_with_ranges >= 34);
  CHECK(checked_multi_chunk >= 25);
}

TEST_CASE("bitap matches compute ranges for minMatchCharLength without exposing them") {
  freak::BitapOptions options;
  options.ignore_location = true;
  options.min_match_char_length = 2;
  const freak::BitapSearcher searcher(u"jhon", options);
  freak::BitapScratch scratch;

  const auto actual = searcher.search_in(u"johannes berg", scratch);
  CHECK(actual.is_match);
  CHECK(actual.score == doctest::Approx(0.5).epsilon(1e-12));
  CHECK(actual.indices.empty());
}

TEST_CASE("bitap matches clear ranges from the previous call on a miss") {
  freak::BitapOptions options;
  options.ignore_location = true;
  options.include_matches = true;
  const freak::BitapSearcher searcher(u"smith", options);
  freak::BitapScratch scratch;

  CHECK(searcher.search_in(u"john smith", scratch).indices.size() == 1u);
  const auto miss = searcher.search_in(u"jon", scratch);
  CHECK_FALSE(miss.is_match);
  CHECK(miss.indices.empty());
  CHECK(scratch.indices.empty());
}

TEST_CASE("bitap matches size ranges to the current text when scratch is reused") {
  freak::BitapOptions options;
  options.ignore_location = true;
  options.include_matches = true;
  const freak::BitapSearcher searcher(u"smith", options);
  freak::BitapScratch scratch;

  CHECK(searcher.search_in(u"john smith", scratch).is_match);
  const auto actual = searcher.search_in(u"xsmit", scratch);
  CHECK(actual.is_match);
  CHECK(actual.score == doctest::Approx(0.2).epsilon(1e-12));
  CHECK(format_ranges(actual.indices) == "[[1,4]]");
}

TEST_CASE("bitap matches drop a field when minMatchCharLength exceeds the pattern length") {
  freak::BitapOptions options;
  options.ignore_location = true;
  options.min_match_char_length = 3;
  const freak::BitapSearcher searcher(u"ab", options);
  freak::BitapScratch scratch;

  const auto actual = searcher.search_in(u"xxab", scratch);
  CHECK_FALSE(actual.is_match);
  CHECK(actual.score == 1.0);
  CHECK(actual.indices.empty());
}

TEST_CASE("bitap matches return no ranges for an empty text") {
  freak::BitapOptions options;
  options.include_matches = true;
  const freak::BitapSearcher searcher(u"jon", options);
  freak::BitapScratch scratch;

  const auto actual = searcher.search_in(u"", scratch);
  CHECK_FALSE(actual.is_match);
  CHECK(actual.score == 1.0);
  CHECK(actual.indices.empty());
}

TEST_CASE("bitap matches treat minMatchCharLength 0 as 1") {
  freak::BitapOptions options;
  options.include_matches = true;
  options.min_match_char_length = 0;
  freak::BitapScratch scratch;

  // Deliberate divergence: fuse returns `{ isMatch: true, score: 0, indices: [[0, -1]] }` here.
  const auto empty = freak::BitapSearcher(u"", options).search_in(u"", scratch);
  CHECK_FALSE(empty.is_match);
  CHECK(empty.indices.empty());

  options.ignore_location = true;
  const auto actual = freak::BitapSearcher(u"jon", options).search_in(u"jon snow", scratch);
  CHECK(actual.is_match);
  CHECK(format_ranges(actual.indices) == "[[0,2]]");
}
