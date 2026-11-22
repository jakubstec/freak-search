#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <thread>
#include <vector>

namespace poc {

class ThreadPool {
 public:
  explicit ThreadPool(uint32_t thread_count);
  ~ThreadPool();

  uint32_t thread_count() const { return static_cast<uint32_t>(workers_.size()) + 1; }

  void parallel_for(uint32_t total, const std::function<void(uint32_t)>& fn);

 private:
  struct Job {
    uint32_t total = 0;
    std::function<void(uint32_t)> fn;
    std::atomic<uint32_t> cursor{0};
    std::atomic<uint32_t> done{0};
    std::atomic<uint32_t> workers_out{0};
    std::atomic<bool> finished{false};
  };

  std::vector<std::thread> workers_;
  Job* active_job_ = nullptr;
  std::mutex job_mutex_;
  std::condition_variable job_cv_;
  std::condition_variable done_cv_;
  bool shutdown_ = false;

  void worker_loop();
  void run_inline(uint32_t total, const std::function<void(uint32_t)>& fn);
};

}  // namespace poc
