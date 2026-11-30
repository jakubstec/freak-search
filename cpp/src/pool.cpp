#include <freak/pool.h>

#include <algorithm>
#include <utility>

namespace freak {

std::size_t default_thread_count() noexcept {
  const unsigned int hc = std::thread::hardware_concurrency();
  return hc <= 1u ? 1u : std::min<std::size_t>(hc, 8u);
}

ThreadPool::ThreadPool(std::size_t thread_count) : worker_count_(thread_count > 1u ? thread_count - 1u : 0u) {
  if (worker_count_ == 0u) return;
  workers_.reserve(worker_count_);
  try {
    for (std::size_t i = 0; i < worker_count_; ++i) workers_.emplace_back([this, idx = i + 1u] { worker_loop(idx); });
  } catch (...) {
    shutdown_workers();
    throw;
  }
}

ThreadPool::~ThreadPool() { shutdown_workers(); }

void ThreadPool::shutdown_workers() noexcept {
  {
    std::lock_guard<std::mutex> lock(mutex_);
    shutdown_ = true;
  }
  work_cv_.notify_all();
  for (std::thread& w : workers_)
    if (w.joinable()) w.join();
}

void ThreadPool::drain_chunks(std::size_t worker_index) noexcept {
  const std::size_t total = job_.total, chunk_size = job_.chunk_size;
  const void* const ctx = job_.ctx;
  const TaskFn invoke = job_.invoke;
  try {
    std::size_t begin = job_.cursor.load(std::memory_order_relaxed);
    while (begin < total) {
      const std::size_t end = (total - begin <= chunk_size) ? total : (begin + chunk_size);
      if (job_.cursor.compare_exchange_weak(begin, end, std::memory_order_relaxed, std::memory_order_relaxed)) {
        if (!invoke(ctx, worker_index, begin, end)) {
          job_.cancelled.store(true, std::memory_order_relaxed);
          job_.cursor.store(total, std::memory_order_relaxed);
          break;
        }
        begin = job_.cursor.load(std::memory_order_relaxed);
      }
    }
  } catch (...) {
    job_.cursor.store(total, std::memory_order_relaxed);
    std::lock_guard<std::mutex> lock(mutex_);
    if (!job_.error) job_.error = std::current_exception();
  }
}

void ThreadPool::wait_for_workers() noexcept {
  if (workers_done_.load(std::memory_order_acquire) < worker_count_) {
    std::unique_lock<std::mutex> lock(mutex_);
    done_cv_.wait(lock, [this] { return workers_done_.load(std::memory_order_acquire) == worker_count_; });
  }
  job_.ctx = nullptr;
  job_.invoke = nullptr;
}

void ThreadPool::worker_loop(std::size_t worker_index) {
  std::uint64_t seen_job_id = 0;
  while (true) {
    {
      std::unique_lock<std::mutex> lock(mutex_);
      work_cv_.wait(lock, [this, seen_job_id] {
        return shutdown_ || published_job_id_.load(std::memory_order_relaxed) != seen_job_id;
      });
      if (shutdown_) return;
      seen_job_id = published_job_id_.load(std::memory_order_relaxed);
    }
    drain_chunks(worker_index);
    // RMW release sequence publishes every chunk write to the caller's `memory_order_acquire` load.
    if (workers_done_.fetch_add(1u, std::memory_order_acq_rel) + 1u == worker_count_) {
      std::lock_guard<std::mutex> lock(mutex_);
      done_cv_.notify_one();
    }
  }
}

bool ThreadPool::run_chunks(
    std::size_t total, std::size_t chunk_size, bool chunk_inline, const void* ctx, TaskFn invoke) {
  if (total == 0u) return true;
  const std::size_t clamped_chunk = std::clamp<std::size_t>(chunk_size, 1u, total);
  std::lock_guard<std::mutex> dispatch_lock(dispatch_mutex_);
  if (worker_count_ == 0u || total <= clamped_chunk) {
    if (!chunk_inline) return invoke(ctx, 0u, 0u, total);
    for (std::size_t begin = 0; begin < total;) {
      const std::size_t end = (total - begin <= clamped_chunk) ? total : (begin + clamped_chunk);
      if (!invoke(ctx, 0u, begin, end)) return false;
      begin = end;
    }
    return true;
  }
  {
    std::lock_guard<std::mutex> lock(mutex_);
    job_.total = total;
    job_.chunk_size = clamped_chunk;
    job_.ctx = ctx;
    job_.invoke = invoke;
    job_.error = nullptr;
    job_.cancelled.store(false, std::memory_order_relaxed);
    job_.cursor.store(0u, std::memory_order_relaxed);
    workers_done_.store(0u, std::memory_order_relaxed);
    published_job_id_.fetch_add(1u, std::memory_order_release);
  }
  work_cv_.notify_all();
  drain_chunks(0u);
  wait_for_workers();
  if (std::exception_ptr err = std::exchange(job_.error, nullptr)) std::rethrow_exception(err);
  return !job_.cancelled.load(std::memory_order_relaxed);
}

}  // namespace freak
