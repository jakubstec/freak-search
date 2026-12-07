#include "staged_documents.hpp"

#include <doctest/doctest.h>

#include <cstdint>
#include <future>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

using margelo::nitro::freaksearch::build_document_snapshot;
using margelo::nitro::freaksearch::projection_size_from_js;
using margelo::nitro::freaksearch::StagedDocuments;

TEST_CASE("projection bridge rejects sizes and offsets outside its integer domain") {
  constexpr auto max_size = std::numeric_limits<std::uint32_t>::max();
  CHECK(projection_size_from_js(0.0) == 0u);
  CHECK(projection_size_from_js(static_cast<double>(max_size)) == max_size);
  for (const double invalid : {-1.0, 0.5, static_cast<double>(max_size) + 1.0,
                               std::numeric_limits<double>::quiet_NaN(),
                               std::numeric_limits<double>::infinity()}) {
    CHECK_THROWS_AS(projection_size_from_js(invalid), std::invalid_argument);
  }
}

TEST_CASE("projection staging checks columns, offsets, lengths and its writer") {
  StagedDocuments documents(2, 1);
  CHECK_THROWS_AS(documents.append(2, 0, {"invalid column"}), std::out_of_range);
  CHECK_THROWS_AS(documents.append(0, 3, {"invalid offset"}), std::invalid_argument);
  CHECK_THROWS_AS(documents.append(0, 1, {"gap"}), std::invalid_argument);
  CHECK_THROWS_AS(documents.append(0, 0, {"1", "2", "3"}), std::invalid_argument);
  auto wrong_writer = std::async(std::launch::async, [&] { documents.append(0, 0, {"wrong writer"}); });
  CHECK_THROWS_AS(wrong_writer.get(), std::logic_error);

  documents.append(0, 0, {"1"});
  CHECK_THROWS_AS(documents.append(0, 0, {"duplicate offset"}), std::invalid_argument);
  CHECK_THROWS_AS(documents.append(0, 1, {"2", "3"}), std::invalid_argument);
  documents.append(0, 1, {"2"});
  documents.append(1, 0, {"John Smith", "Jon Snow"});
  const auto snapshot = std::move(documents).build({1.0}, {});
  CHECK(snapshot->ids == std::vector<std::string>{"1", "2"});
  REQUIRE(snapshot->field_count() == 2u);
  CHECK(snapshot->field_text(0) == u"john smith");
  CHECK(snapshot->field_text(1) == u"jon snow");
}

TEST_CASE("staged documents build on a worker with the same snapshot as direct documents") {
  const std::string name = "Jos\xC3\xA9 Garc\xC3\xAD" "a";
  const auto expected = build_document_snapshot({"1", "2"}, {{name, "Jon Snow"}, {"", "jon@example.com"}},
                                                {2.0, 1.0}, {true, true});
  auto documents = std::make_unique<StagedDocuments>(2, 2);
  documents->append(0, 0, {"1", "2"});
  documents->append(1, 0, {name});
  documents->append(1, 1, {"Jon Snow"});
  documents->append(2, 0, {"", "jon@example.com"});
  auto worker = std::async(std::launch::async, [documents = std::move(documents)] {
    return std::move(*documents).build({2.0, 1.0}, {true, true});
  });
  const auto snapshot = worker.get();
  CHECK(snapshot->ids == expected->ids);
  CHECK(snapshot->blob == expected->blob);
  CHECK(snapshot->index_maps == expected->index_maps);
  REQUIRE(snapshot->key_count() == expected->key_count());
  REQUIRE(snapshot->field_count() == expected->field_count());
  for (std::size_t key = 0; key < snapshot->keys.size(); ++key) {
    CHECK(snapshot->keys[key].name == expected->keys[key].name);
    CHECK(snapshot->keys[key].weight == expected->keys[key].weight);
  }
}

TEST_CASE("staging accepts empty projections and rejects incomplete or invalid builds") {
  CHECK(StagedDocuments(0, 1).build({1.0}, {})->record_count() == 0u);
  CHECK_THROWS_AS(StagedDocuments(1, 1).build({1.0}, {}), std::invalid_argument);

  StagedDocuments incomplete(2, 1);
  incomplete.append(0, 0, {"1", "2"});
  incomplete.append(1, 0, {"John Smith"});
  CHECK_THROWS_AS(std::move(incomplete).build({1.0}, {}), std::invalid_argument);

  constexpr auto max_weight = std::numeric_limits<double>::max();
  CHECK_THROWS_AS(StagedDocuments(0, 1).build({}, {}), std::invalid_argument);
  CHECK_THROWS_AS(StagedDocuments(0, 1).build({0.0}, {}), std::invalid_argument);

  auto documents = std::make_unique<StagedDocuments>(1, 2);
  documents->append(0, 0, {"1"});
  documents->append(1, 0, {"John Smith"});
  documents->append(2, 0, {"john@example.com"});
  auto worker = std::async(std::launch::async, [documents = std::move(documents)] {
    return std::move(*documents).build({max_weight, max_weight}, {});
  });
  CHECK_THROWS_AS(static_cast<void>(worker.get()), std::invalid_argument);
}
