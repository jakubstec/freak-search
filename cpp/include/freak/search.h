#pragma once

#include <freak/bitap.h>
#include <freak/pool.h>
#include <freak/snapshot.h>

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace freak {

inline constexpr std::size_t kFieldChunkSize = 64;
// Collections with fewer indexed fields scan inline on the calling thread without waking the pool.
inline constexpr std::size_t kParallelFieldThreshold = 512;

enum class QueryMode : std::uint8_t {
  Whole,
  AllTerms,
};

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
  QueryMode query_mode = QueryMode::Whole;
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

class GenerationCounter {
 public:
  explicit GenerationCounter(std::uint64_t initial = 0) noexcept : latest_(initial) {}
  GenerationCounter(const GenerationCounter&) = delete;
  GenerationCounter& operator=(const GenerationCounter&) = delete;

  std::uint64_t current() const noexcept { return latest_.load(std::memory_order_acquire); }
  std::uint64_t next() noexcept { return latest_.fetch_add(1u, std::memory_order_acq_rel) + 1u; }

 private:
  std::atomic<std::uint64_t> latest_{0};
};

struct CancelToken {
  const GenerationCounter* counter = nullptr;
  std::uint64_t generation = 0;

  bool is_cancelled() const noexcept { return counter != nullptr && counter->current() != generation; }
};

enum class SearchStatus : std::uint8_t {
  Completed,
  Cancelled,
};

struct SearchResult {
  SearchStatus status = SearchStatus::Completed;
  std::uint64_t generation = 0;
  std::vector<SearchHit> hits;

  constexpr bool cancelled() const noexcept { return status == SearchStatus::Cancelled; }
  constexpr bool completed() const noexcept { return status == SearchStatus::Completed; }
  friend bool operator==(const SearchResult&, const SearchResult&) = default;
};

struct ScoredRecord {
  std::uint32_t record_index = 0;
  std::size_t field_begin = 0;
  std::size_t field_end = 0;
  double score = 1.0;
};

struct alignas(128) WorkerBitapScratch {
  BitapScratch bitap;
  std::size_t scanned_fields = 0;
};

struct SearchScratch {
  std::vector<char16_t> query_units;
  std::vector<std::u16string> terms;
  BitapSearcher searcher;
  BitapScratch bitap;
  std::vector<WorkerBitapScratch> worker_bitap;
  std::vector<double> field_scores;
  std::vector<double> term_score_sums;
  std::vector<ScoredRecord> scored_records;
  std::size_t last_scanned_fields = 0;
};

std::vector<SearchHit> search(
    const Snapshot& snapshot,
    std::string_view query,
    const SearchOptions& options,
    SearchScratch& scratch);
std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, ThreadPool& pool, SearchScratch& scratch);
std::vector<SearchHit> search(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options = {});
SearchResult search_cancellable(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, CancelToken cancel, SearchScratch& scratch);
SearchResult search_cancellable(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, CancelToken cancel, ThreadPool& pool, SearchScratch& scratch);
SearchResult search_cancellable(
    const Snapshot& snapshot, std::string_view query, const SearchOptions& options, CancelToken cancel);

struct IndexOptions {
  NormalizeOptions normalize{};
  std::size_t threads = default_thread_count();
};

// Owns one immutable `Snapshot` slot, one reusable `ThreadPool`, and warm per-worker scratch.
class Index {
 public:
  explicit Index(IndexOptions options = {}) : normalize_options_(options.normalize), pool_(options.threads) {
    scratch_.worker_bitap.resize(pool_.thread_count());
  }
  explicit Index(std::size_t threads, NormalizeOptions normalize = {}) : Index(IndexOptions{normalize, threads}) {}
  Index(const Index&) = delete;
  Index& operator=(const Index&) = delete;

  std::size_t thread_count() const noexcept { return pool_.thread_count(); }
  std::uint64_t dispatched_job_count() const noexcept { return pool_.dispatched_job_count(); }
  std::uint64_t generation() const noexcept { return generation_.current(); }
  std::uint64_t next_generation() const noexcept { return generation_.next(); }
  std::uint64_t cancel() const noexcept { return generation_.next(); }
  std::size_t last_scanned_fields() const noexcept;
  void set_documents(
      std::vector<std::string> ids, std::span<const KeySpec> keys, std::span<const std::vector<std::string>> cols) {
    snapshot_.store(build_snapshot(std::move(ids), keys, cols, normalize_options_));
  }
  void set_snapshot(std::shared_ptr<const Snapshot> s) noexcept { snapshot_.store(std::move(s)); }
  std::shared_ptr<const Snapshot> snapshot() const noexcept { return snapshot_.load(); }
  std::vector<SearchHit> search(std::string_view query, const SearchOptions& options = {}) const;
  SearchResult search_cancellable(std::string_view query, const SearchOptions& options = {}) const;
  SearchResult search_cancellable(
      std::string_view query, std::uint64_t generation, const SearchOptions& options = {}) const;

 private:
  NormalizeOptions normalize_options_{};
  SnapshotSlot snapshot_;
  mutable GenerationCounter generation_;
  mutable ThreadPool pool_;
  mutable std::mutex search_mutex_;
  mutable SearchScratch scratch_;
};

}  // namespace freak
