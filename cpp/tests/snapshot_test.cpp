#include <doctest/doctest.h>

#include <freak/snapshot.h>

#include <atomic>
#include <limits>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>
#include <vector>

namespace {
using Cols = std::vector<std::vector<std::string>>;
using Keys = std::vector<freak::KeySpec>;
}  // namespace

TEST_CASE("snapshot layout for the five-contact mini-corpus matches PRZEWODNIK 6.1") {
  const Keys keys = {{"name", 1.0}, {"email", 0.5}};
  const Cols columns = {
      {"John Smith", "Jon Snow", "Johannes Berg", "Jos\xC3\xA9 Garc\xC3\xAD" "a", "Smith & Co"},
      {"john@x.com", "js@night.org", "hannes@x.com", "jose@x.com", "office@smith.com"},
  };
  const auto snap = freak::build_snapshot({"1", "2", "3", "4", "5"}, keys, columns);

  REQUIRE(snap != nullptr);
  CHECK_FALSE(snap->normalize_options.is_case_sensitive);
  CHECK(snap->normalize_options.ignore_diacritics);
  CHECK(snap->record_count() == 5u);
  REQUIRE(snap->key_count() == 2u);
  CHECK(snap->keys[0].name == "name");
  CHECK(snap->keys[0].weight == doctest::Approx(2.0 / 3.0).epsilon(1e-12));
  CHECK(snap->keys[1].name == "email");
  CHECK(snap->keys[1].weight == doctest::Approx(1.0 / 3.0).epsilon(1e-12));

  struct Expected {
    std::size_t offset;
    std::uint32_t length, record_index, key_index;
    double norm;
    std::u16string_view text;
  } const expected[] = {
      {0u, 10u, 0u, 0u, 0.707, u"john smith"},     {10u, 10u, 0u, 1u, 1.0, u"john@x.com"},
      {20u, 8u, 1u, 0u, 0.707, u"jon snow"},       {28u, 12u, 1u, 1u, 1.0, u"js@night.org"},
      {40u, 13u, 2u, 0u, 0.707, u"johannes berg"}, {53u, 12u, 2u, 1u, 1.0, u"hannes@x.com"},
      {65u, 11u, 3u, 0u, 0.707, u"jose garcia"},   {76u, 10u, 3u, 1u, 1.0, u"jose@x.com"},
      {86u, 10u, 4u, 0u, 0.577, u"smith & co"},    {96u, 16u, 4u, 1u, 1.0, u"office@smith.com"},
  };

  REQUIRE(snap->field_count() == 10u);
  CHECK(snap->blob.size() == 112u);
  CHECK(snap->blob.size() == snap->blob.capacity());
  CHECK(snap->fields.size() == snap->fields.capacity());
  CHECK(snap->index_maps.empty());
  CHECK(snap->index_maps.capacity() == 0u);

  for (std::size_t i = 0; i < 10u; ++i) {
    const auto& f = snap->fields[i];
    CHECK(f.offset == expected[i].offset);
    CHECK(f.length == expected[i].length);
    CHECK(f.record_index == expected[i].record_index);
    CHECK(f.key_index == expected[i].key_index);
    CHECK(f.source_utf16_length == expected[i].length);
    CHECK(f.norm == doctest::Approx(expected[i].norm).epsilon(1e-12));
    CHECK_FALSE(f.has_index_map());
    CHECK(snap->field_index_map(i).empty());
    CHECK(snap->field_text(i) == expected[i].text);
  }
}

TEST_CASE("snapshot normalizes weights by keys, skips blank fields, and validates inputs") {
  const Keys three_keys = {{"address.city", 2.0}, {"company.title", 1.0}, {"phone", 1.0}};
  const auto single = freak::build_snapshot({"a"}, three_keys, Cols{{"Warsaw"}, {"Eng"}, {"123"}});
  const auto fifty = freak::build_snapshot(
      std::vector<std::string>(50, "id"), three_keys, Cols(3, std::vector<std::string>(50, "Warsaw")));

  CHECK(single->keys[0].weight == doctest::Approx(0.5).epsilon(1e-12));
  CHECK(single->keys[1].weight == doctest::Approx(0.25).epsilon(1e-12));
  CHECK(fifty->field_weight(0) == doctest::Approx(0.5).epsilon(1e-12));

  const Keys two_keys = {{"name", 1.0}, {"email", 0.5}};
  const auto sparse = freak::build_snapshot(
      {"1", "2", "3"}, two_keys, Cols{{"John", "   ", "\xCC\x81"}, {"", "\t\n\xC2\xA0\xE3\x80\x80", "c@x.com"}});
  REQUIRE(sparse->field_count() == 2u);
  CHECK(sparse->fields[0].record_index == 0u);
  CHECK(sparse->fields[0].key_index == 0u);
  CHECK(sparse->field_text(0) == u"john");
  CHECK(sparse->fields[1].record_index == 2u);
  CHECK(sparse->fields[1].key_index == 1u);
  CHECK(sparse->field_text(1) == u"c@x.com");

  CHECK(freak::build_snapshot({}, two_keys, Cols{{}, {}})->field_count() == 0u);
  CHECK(freak::build_snapshot({"1", "2"}, Keys{}, Cols{})->record_count() == 2u);

  const freak::NormalizeOptions custom_opts{true, true};
  const auto all_empty_fields = freak::build_snapshot(
      {"1", "2"}, two_keys, Cols{{"   ", "\xCC\x81"}, {"", "\xCC\x80\xCC\x82"}}, custom_opts);
  REQUIRE(all_empty_fields != nullptr);
  CHECK(all_empty_fields->normalize_options.is_case_sensitive);
  CHECK(all_empty_fields->normalize_options.ignore_diacritics);
  CHECK(all_empty_fields->record_count() == 2u);
  REQUIRE(all_empty_fields->key_count() == 2u);
  CHECK(all_empty_fields->keys[0].weight == doctest::Approx(2.0 / 3.0).epsilon(1e-12));
  CHECK(all_empty_fields->keys[1].weight == doctest::Approx(1.0 / 3.0).epsilon(1e-12));
  CHECK(all_empty_fields->field_count() == 0u);
  CHECK(all_empty_fields->fields.capacity() == 0u);
  CHECK(all_empty_fields->blob.capacity() == 0u);
  CHECK(all_empty_fields->index_maps.capacity() == 0u);

  const auto empty_ids = freak::build_snapshot({}, two_keys, Cols{{}, {}}, {true, false});
  CHECK(empty_ids->normalize_options.is_case_sensitive);
  CHECK_FALSE(empty_ids->normalize_options.ignore_diacritics);

  const double nan = std::numeric_limits<double>::quiet_NaN();
  const double inf = std::numeric_limits<double>::infinity();
  CHECK_THROWS_AS(freak::build_snapshot({"1"}, two_keys, Cols{{"only_one"}}), std::invalid_argument);
  CHECK_THROWS_AS(freak::build_snapshot({"1", "2"}, two_keys, Cols{{"a"}, {"b", "c"}}), std::invalid_argument);
  for (double bad : {0.0, -1.0, nan, inf}) {
    CHECK_THROWS_AS(freak::build_snapshot({"1"}, Keys{{"k", bad}}, Cols{{"a"}}), std::invalid_argument);
  }
  CHECK_THROWS_AS(freak::build_snapshot({"1"}, Keys{{"a", 1e308}, {"b", 1e308}}, Cols{{"x"}, {"y"}}), std::invalid_argument);
}

TEST_CASE("snapshot stores index maps only for non-identity fields") {
  const Keys keys = {{"name", 1.0}};
  const Cols cols = {{
      "John Smith", "Jos\xC3\xA9 Garc\xC3\xAD" "a", "Search \xF0\x9F\x94\x8D icon",
      "Stra\xC3\x9F" "e", "Jose\xCC\x81", "Jose\xCC\x81 Stra\xC3\x9F" "e",
  }};
  const auto snap = freak::build_snapshot({"0", "1", "2", "3", "4", "5"}, keys, cols);

  REQUIRE(snap->field_count() == 6u);
  CHECK_FALSE(snap->fields[0].has_index_map());
  CHECK_FALSE(snap->fields[1].has_index_map());
  CHECK_FALSE(snap->fields[2].has_index_map());
  CHECK(snap->fields[2].source_utf16_length == 14u);

  auto to_vec = [&](std::size_t idx) {
    const auto span = snap->field_index_map(idx);
    return std::vector<std::uint32_t>(span.begin(), span.end());
  };
  CHECK(to_vec(3) == std::vector<std::uint32_t>{0, 1, 2, 3, 4, 4, 5});
  CHECK(to_vec(4) == std::vector<std::uint32_t>{0, 1, 2, 3});
  // Net length stays 12 (-1 contraction + 1 expansion), yet indices 4..9 shift.
  CHECK(snap->fields[5].length == 12u);
  CHECK(snap->fields[5].source_utf16_length == 12u);
  CHECK(to_vec(5) == std::vector<std::uint32_t>{0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 10, 11});
  CHECK(snap->index_maps.size() == 23u);
  CHECK(snap->index_maps.size() == snap->index_maps.capacity());

  const auto raw = freak::build_snapshot({"0"}, keys, Cols{{"Stra\xC3\x9F" "e"}}, {true, false});
  CHECK(raw->normalize_options.is_case_sensitive);
  CHECK_FALSE(raw->normalize_options.ignore_diacritics);
  CHECK(raw->field_text(0) == u"Stra\u00DFe");
  CHECK(raw->index_maps.empty());
}

TEST_CASE("SnapshotSlot preserves reader lifetime across concurrent swaps under TSan") {
  freak::SnapshotSlot empty_slot;
  CHECK(empty_slot.load() == nullptr);
  empty_slot.store(nullptr);
  CHECK(empty_slot.load() == nullptr);

  const Keys keys = {{"name", 1.0}, {"email", 0.5}};
  freak::SnapshotSlot slot(freak::build_snapshot({"1"}, keys, Cols{{"John Smith"}, {"john@x.com"}}));

  auto held = slot.load();
  REQUIRE(held != nullptr);
  slot.store(nullptr);
  CHECK(slot.load() == nullptr);
  CHECK(held->record_count() == 1u);
  CHECK(held->field_text(0) == u"john smith");
  CHECK(held.use_count() == 1);

  slot.store(freak::build_snapshot({"2", "3"}, keys, Cols{{"Jon", "Stra\xC3\x9F" "e"}, {"a@b", "c@d"}}));
  CHECK(held->record_count() == 1u);
  CHECK(held.use_count() == 1);
  held.reset();

  std::atomic<bool> stop{false};
  std::atomic<std::size_t> reads{0};
  std::vector<std::thread> readers;
  for (int t = 0; t < 4; ++t) {
    readers.emplace_back([&]() {
      while (!stop.load(std::memory_order_relaxed)) {
        const auto s = slot.load();
        if (!s) continue;
        std::size_t units = 0;
        for (std::size_t i = 0; i < s->field_count(); ++i) {
          units += s->field_text(i).size() + s->field_index_map(i).size();
        }
        if (units > 0u) reads.fetch_add(1u, std::memory_order_relaxed);
      }
    });
  }

  std::vector<std::thread> writers;
  for (int w = 0; w < 2; ++w) {
    writers.emplace_back([&, w]() {
      for (int iter = 0; iter < 300; ++iter) {
        if (iter % 19 == 18) {
          slot.store(nullptr);
          continue;
        }
        const std::size_t n = static_cast<std::size_t>((iter % 7) + 1);
        std::vector<std::string> ids(n, std::to_string(w * 1000 + iter));
        std::vector<std::string> names(n, (iter % 2 == 0) ? "Stra\xC3\x9F" "e M\xC3\xBCller" : "Jos\xC3\xA9");
        std::vector<std::string> emails(n, "user@example.com");
        slot.store(freak::build_snapshot(
            std::move(ids), keys, Cols{std::move(names), std::move(emails)}));
      }
    });
  }

  for (auto& w : writers) w.join();
  stop.store(true, std::memory_order_relaxed);
  for (auto& r : readers) r.join();
  CHECK(reads.load() > 0u);
  REQUIRE(slot.load() != nullptr);
}
