#pragma once

#include <atomic>
#include <condition_variable>
#include <cstddef>
#include <cstdint>
#include <mutex>
#include <thread>
#include <vector>

namespace freak {

inline constexpr std::size_t kDefaultChunkSize = 64;

std::size_t default_thread_count() noexcept;

// Fixed-size worker pool reused across queries (`worker_index == 0` on caller + `N - 1` workers).
class ThreadPool {
 public:
  explicit ThreadPool(std::size_t thread_count = default_thread_count());
  ~ThreadPool();
  ThreadPool(const ThreadPool&) = delete;
  ThreadPool& operator=(const ThreadPool&) = delete;

  std::size_t thread_count() const noexcept { return worker_count_ + 1u; }
  std::uint64_t dispatched_job_count() const noexcept {
    return published_job_id_.load(std::memory_order_acquire);
  }

  template <typename Fn>
  void parallel_for(std::size_t total, std::size_t chunk_size, const Fn& fn) {
    run_chunks(total, chunk_size, &fn, [](const void* ctx, std::size_t w, std::size_t b, std::size_t e) {
      (*static_cast<const Fn*>(ctx))(w, b, e);
    });
  }

  template <typename Fn>
  void parallel_for(std::size_t total, const Fn& fn) { parallel_for(total, kDefaultChunkSize, fn); }

 private:
  using TaskFn = void (*)(const void*, std::size_t, std::size_t, std::size_t);

  struct Job {
    std::size_t total = 0;
    std::size_t chunk_size = kDefaultChunkSize;
    const void* ctx = nullptr;
    TaskFn invoke = nullptr;
    alignas(64) std::atomic<std::size_t> cursor{0};
  };

  void run_chunks(std::size_t total, std::size_t chunk_size, const void* ctx, TaskFn invoke);
  void drain_chunks(std::size_t worker_index);
  void wait_for_workers() noexcept;
  void worker_loop(std::size_t worker_index);
  void shutdown_workers() noexcept;

  const std::size_t worker_count_ = 0;
  std::mutex dispatch_mutex_;
  std::mutex mutex_;
  std::condition_variable work_cv_;
  std::condition_variable done_cv_;
  Job job_;
  std::atomic<std::uint64_t> published_job_id_{0};
  alignas(64) std::atomic<std::size_t> workers_done_{0};
  bool shutdown_ = false;
  std::vector<std::thread> workers_;
};

}  // namespace freak
