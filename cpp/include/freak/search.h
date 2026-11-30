#pragma once

#include <freak/bitap.h>
#include <freak/pool.h>
#include <freak/snapshot.h>

#include <cstddef>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace freak {

inline constexpr std::size_t kFieldChunkSize = 64;
// Collections with fewer indexed fields scan inline on the calling thread without waking the pool.
inline constexpr std::size_t kParallelFieldThreshold = 512;

struct SearchOptions {
  std::uint32_t location = 0;
  double threshold = 0.6;
  std::uint32_t distance = 100;
  bool ignore_location = true;
  bool find_all_matches = false;
  std::uint32_t min_match_char_length = 1;
  bool include_matches = true;
  std::optional<std::size_t> limit = std::nullopt;
  std::optional<double> max_score = std::nullopt;
};

struct FieldMatch {
  std::string key;
  std::vector<MatchRange> indices;

  friend bool operator==(const FieldMatch&, const FieldMatch&) = default;
};

struct SearchHit {
  std::uint32_t record_index = 0;
  std::string id;
  double score = 1.0;
  std::vector<FieldMatch> matches;

  friend bool operator==(const SearchHit&, const SearchHit&) = default;
};

struct ScoredRecord {
  std::uint32_t record_index = 0;
  std::size_t field_begin = 0;
  std::size_t field_end = 0;
  double score = 1.0;
};

struct alignas(64) WorkerBitapScratch {
  BitapScratch bitap;
};

struct SearchScratch {
  std::vector<char16_t> query_units;
  BitapSearcher searcher;
  BitapScratch bitap;
  std::vector<WorkerBitapScratch> worker_bitap;
  std::vector<double> field_scores;
  std::vector<ScoredRecord> scored_records;
};

std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, SearchScratch& scratch);
std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, ThreadPool& pool, SearchScratch& scratch);
std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options = {});

struct IndexOptions {
  NormalizeOptions normalize{};
  std::size_t threads = default_thread_count();
};

// Owns one immutable `Snapshot` slot, one reusable `ThreadPool`, and warm per-worker scratch.
class Index {
 public:
  explicit Index(IndexOptions options = {})
      : normalize_options_(options.normalize), pool_(options.threads) {
    scratch_.worker_bitap.resize(pool_.thread_count());
  }
  explicit Index(std::size_t threads, NormalizeOptions normalize = {})
      : Index(IndexOptions{normalize, threads}) {}
  Index(const Index&) = delete;
  Index& operator=(const Index&) = delete;

  std::size_t thread_count() const noexcept { return pool_.thread_count(); }
  std::uint64_t dispatched_job_count() const noexcept { return pool_.dispatched_job_count(); }

  void set_documents(
      std::vector<std::string> ids, std::span<const KeySpec> keys, std::span<const std::vector<std::string>> cols) {
    snapshot_.store(build_snapshot(std::move(ids), keys, cols, normalize_options_));
  }
  void set_snapshot(std::shared_ptr<const Snapshot> s) noexcept { snapshot_.store(std::move(s)); }
  std::shared_ptr<const Snapshot> snapshot() const noexcept { return snapshot_.load(); }
  std::vector<SearchHit> search(std::string_view query, const SearchOptions& options = {}) const;

 private:
  NormalizeOptions normalize_options_{};
  SnapshotSlot snapshot_;
  mutable ThreadPool pool_;
  mutable std::mutex search_mutex_;
  mutable SearchScratch scratch_;
};

}  // namespace freak
