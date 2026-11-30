#include <freak/pool.h>

#include <algorithm>

namespace freak {

std::size_t default_thread_count() noexcept {
  const unsigned int hc = std::thread::hardware_concurrency();
  return hc <= 1u ? 1u : std::min<std::size_t>(hc, 8u);
}

ThreadPool::ThreadPool(std::size_t thread_count)
    : worker_count_(thread_count > 1u ? thread_count - 1u : 0u) {
  if (worker_count_ == 0u) return;
  workers_.reserve(worker_count_);
  try {
    for (std::size_t i = 0; i < worker_count_; ++i) {
      workers_.emplace_back([this, idx = i + 1u] { worker_loop(idx); });
    }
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
  for (std::thread& w : workers_) {
    if (w.joinable()) w.join();
  }
}

void ThreadPool::drain_chunks(std::size_t worker_index) {
  const std::size_t total = job_.total;
  const std::size_t chunk_size = job_.chunk_size;
  const void* const ctx = job_.ctx;
  const TaskFn invoke = job_.invoke;
  while (true) {
    const std::size_t begin = job_.cursor.fetch_add(chunk_size, std::memory_order_relaxed);
    if (begin >= total) break;
    const std::size_t end = (total - begin < chunk_size) ? total : (begin + chunk_size);
    invoke(ctx, worker_index, begin, end);
  }
}

void ThreadPool::wait_for_workers() noexcept {
  if (workers_done_.load(std::memory_order_acquire) < worker_count_) {
    std::unique_lock<std::mutex> lock(mutex_);
    done_cv_.wait(
        lock, [this] { return workers_done_.load(std::memory_order_acquire) == worker_count_; });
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
    // Each worker increments `workers_done_` once per `seen_job_id`; the RMW release sequence
    // publishes all chunk writes to the caller's `memory_order_acquire` load.
    if (workers_done_.fetch_add(1u, std::memory_order_acq_rel) + 1u == worker_count_) {
      std::lock_guard<std::mutex> lock(mutex_);
      done_cv_.notify_one();
    }
  }
}

void ThreadPool::run_chunks(
    std::size_t total, std::size_t chunk_size, const void* ctx, TaskFn invoke) {
  if (total == 0u) return;
  const std::size_t clamped_chunk = std::clamp<std::size_t>(chunk_size, 1u, total);
  if (worker_count_ == 0u || total <= clamped_chunk) {
    invoke(ctx, 0u, 0u, total);
    return;
  }

  std::lock_guard<std::mutex> dispatch_lock(dispatch_mutex_);
  {
    std::lock_guard<std::mutex> lock(mutex_);
    job_.total = total;
    job_.chunk_size = clamped_chunk;
    job_.ctx = ctx;
    job_.invoke = invoke;
    job_.cursor.store(0u, std::memory_order_relaxed);
    workers_done_.store(0u, std::memory_order_relaxed);
    published_job_id_.fetch_add(1u, std::memory_order_release);
  }
  work_cv_.notify_all();

  try {
    drain_chunks(0u);
  } catch (...) {
    wait_for_workers();
    throw;
  }
  wait_for_workers();
}

}  // namespace freak
