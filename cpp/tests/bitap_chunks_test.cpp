#include <doctest/doctest.h>

#include <freak/bitap.h>

#include <string>
#include <vector>

namespace {

using Ranges = std::vector<freak::MatchRange>;

Ranges ranges_of(const freak::BitapResult& result) { return {result.indices.begin(), result.indices.end()}; }

freak::BitapOptions matches_options(double threshold, bool ignore_location) {
  freak::BitapOptions options;
  options.threshold = threshold;
  options.ignore_location = ignore_location;
  options.include_matches = true;
  return options;
}

}  // namespace

TEST_CASE("bitap chunks average a matching and a missed chunk of a 40 unit pattern") {
  for (const bool ignore_location : {true, false}) {
    INFO("ignore_location=" << ignore_location);
    const freak::BitapSearcher searcher(
        u"smith & co partners: john smith, jon sno", matches_options(0.2, ignore_location));
    freak::BitapScratch scratch;

    const auto actual = searcher.search_in(u"smith & co partners: john smith", scratch);
    CHECK(actual.is_match);
    CHECK(actual.score == doctest::Approx(0.515625).epsilon(1e-12));
    CHECK(ranges_of(actual) == Ranges{{0u, 30u}});
  }
}

TEST_CASE("bitap chunks split exactly 64 units into two non-overlapping chunks") {
  const std::u16string pattern = u"john smith and jon snow at work.johannes berg and jose garcia to";
  REQUIRE(pattern.size() == 64u);
  const std::u16string text = u"contact: johannes berg and jose garcia to";
  freak::BitapScratch scratch;

  const auto ignored = freak::BitapSearcher(pattern, matches_options(0.3, true)).search_in(text, scratch);
  CHECK(ignored.is_match);
  CHECK(ignored.score == doctest::Approx(0.5005).epsilon(1e-12));
  CHECK(ranges_of(ignored) == Ranges{{9u, 40u}});

  auto options = matches_options(0.3, false);
  options.distance = 1000;
  const auto located = freak::BitapSearcher(pattern, options).search_in(text, scratch);
  CHECK(located.is_match);
  CHECK(located.score == doctest::Approx(0.5115).epsilon(1e-12));
  CHECK(ranges_of(located) == Ranges{{9u, 40u}});
}

TEST_CASE("bitap chunks overlap the last chunk of a 33 unit pattern by 31 units") {
  for (const bool ignore_location : {true, false}) {
    INFO("ignore_location=" << ignore_location);
    const freak::BitapSearcher searcher(u"john smith, jon snow, smith & co!", matches_options(0.6, ignore_location));
    freak::BitapScratch scratch;

    const auto actual = searcher.search_in(u"john smith, jon snow, smith & co", scratch);
    CHECK(actual.is_match);
    CHECK(actual.score == doctest::Approx(0.016125).epsilon(1e-12));
    CHECK(ranges_of(actual) == Ranges{{0u, 31u}});
  }
}

TEST_CASE("bitap chunks shift the expected location by each chunk start") {
  const std::u16string pattern = u"john smith, jon snow and johannes berg!!";
  freak::BitapScratch scratch;

  const auto actual = freak::BitapSearcher(pattern, matches_options(0.6, false)).search_in(pattern + u"x", scratch);
  CHECK(actual.is_match);
  CHECK(actual.score == doctest::Approx(0.001).epsilon(1e-12));
  CHECK(ranges_of(actual) == Ranges{{0u, 39u}});

  auto far = matches_options(0.6, false);
  far.location = 4294967295u;
  const auto clamped = freak::BitapSearcher(pattern, far).search_in(u"xx" + pattern, scratch);
  CHECK(clamped.is_match);
  CHECK(clamped.score == doctest::Approx(0.36).epsilon(1e-12));
  CHECK(ranges_of(clamped) == Ranges{{2u, 41u}});
}

TEST_CASE("bitap chunks clear multi-chunk ranges before a shorter search reuses the scratch") {
  const freak::BitapSearcher long_searcher(
      u"john smith, jon snow and johannes berg!!", matches_options(0.6, true));
  const freak::BitapSearcher short_searcher(u"zzz", matches_options(0.6, true));
  freak::BitapScratch scratch;

  CHECK(long_searcher.search_in(u"__john smith, jon snow and johannes berg!!__", scratch).is_match);
  const auto miss = short_searcher.search_in(u"john smith", scratch);
  CHECK_FALSE(miss.is_match);
  CHECK(miss.indices.empty());
}
