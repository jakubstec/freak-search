#include "pool.hpp"

#include <condition_variable>
#include <mutex>

namespace poc {

namespace {

constexpr uint32_t kInlineThreshold = 512;

}  // namespace

ThreadPool::ThreadPool(uint32_t thread_count) {
  if (thread_count <= 1) {
    return;
  }
  const uint32_t workers = thread_count - 1;
  for (uint32_t i = 0; i < workers; ++i) {
    workers_.emplace_back([this] { worker_loop(); });
  }
}

ThreadPool::~ThreadPool() {
  {
    std::lock_guard<std::mutex> lock(job_mutex_);
    shutdown_ = true;
  }
  job_cv_.notify_all();
  for (auto& w : workers_) {
    if (w.joinable()) {
      w.join();
    }
  }
}

void ThreadPool::run_inline(uint32_t total, const std::function<void(uint32_t)>& fn) {
  for (uint32_t i = 0; i < total; ++i) {
    fn(i);
  }
}

void ThreadPool::worker_loop() {
  while (true) {
    Job* job = nullptr;
    {
      std::unique_lock<std::mutex> lock(job_mutex_);
      job_cv_.wait(lock, [this] { return shutdown_ || active_job_ != nullptr; });
      if (shutdown_) {
        return;
      }
      job = active_job_;
    }

    while (!job->finished.load(std::memory_order_acquire)) {
      const uint32_t idx = job->cursor.fetch_add(1, std::memory_order_relaxed);
      if (idx >= job->total) {
        break;
      }
      job->fn(idx);
      job->done.fetch_add(1, std::memory_order_relaxed);
    }

    {
      std::lock_guard<std::mutex> lock(job_mutex_);
      job->workers_out.fetch_add(1, std::memory_order_relaxed);
      done_cv_.notify_all();
    }
  }
}

void ThreadPool::parallel_for(uint32_t total, const std::function<void(uint32_t)>& fn) {
  if (total == 0) {
    return;
  }
  if (workers_.empty() || total < kInlineThreshold) {
    run_inline(total, fn);
    return;
  }

  Job job;
  job.total = total;
  job.fn = fn;
  job.cursor.store(0, std::memory_order_relaxed);
  job.done.store(0, std::memory_order_relaxed);
  job.finished.store(false, std::memory_order_relaxed);
  job.workers_out.store(0, std::memory_order_relaxed);

  const uint32_t workers_expected = static_cast<uint32_t>(workers_.size()) + 1;

  {
    std::lock_guard<std::mutex> lock(job_mutex_);
    active_job_ = &job;
  }
  job_cv_.notify_all();

  while (!job.finished.load(std::memory_order_acquire)) {
    const uint32_t idx = job.cursor.fetch_add(1, std::memory_order_relaxed);
    if (idx >= total) {
      break;
    }
    fn(idx);
    job.done.fetch_add(1, std::memory_order_relaxed);
  }

  job.finished.store(true, std::memory_order_release);
  job_cv_.notify_all();

  {
    std::unique_lock<std::mutex> lock(job_mutex_);
    done_cv_.wait(lock, [&job, workers_expected] {
      return job.done.load(std::memory_order_relaxed) >= job.total &&
             job.workers_out.load(std::memory_order_relaxed) >= workers_expected;
    });
    active_job_ = nullptr;
  }
  job_cv_.notify_all();
}

}  // namespace poc
