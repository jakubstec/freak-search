#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#include "corpus_io.hpp"
#include "index.hpp"
#include "util.hpp"

namespace {

struct Options {
  std::string corpus_path;
  std::string query;
  std::string mode = "bitap";
  float threshold = 0.6f;
  uint32_t limit = 20;
  uint32_t threads = 1;
  uint32_t iterations = 50;
  bool load_only = false;
  bool ingest_only = false;
  bool print_ids = false;
};

void print_usage() {
  std::fprintf(stderr,
               "poc_bench — desktop search benchmark\n\n"
               "Usage:\n"
               "  poc_bench --corpus <path.json> --query <q> [options]\n"
               "  poc_bench --help\n\n"
               "Options:\n"
               "  --mode exact|bitap     default: bitap\n"
               "  --threshold <float>    default: 0.6\n"
               "  --threads <n>          default: 1\n"
               "  --limit <n>            default: 20\n"
               "  --iterations <n>       default: 50\n"
               "  --load-only            print corpus stats, no search\n"
               "  --ingest-only          time setDocuments only\n"
               "  --print-ids            print hit ids on last line\n");
}

bool parse_args(int argc, char** argv, Options& opts) {
  for (int i = 1; i < argc; ++i) {
    const std::string arg = argv[i];
    if (arg == "--help" || arg == "-h") {
      print_usage();
      return false;
    }
    auto need = [&](const char* name) -> std::string {
      if (i + 1 >= argc) {
        std::fprintf(stderr, "missing value for %s\n", name);
        std::exit(1);
      }
      return argv[++i];
    };
    if (arg == "--corpus") {
      opts.corpus_path = need("--corpus");
    } else if (arg == "--query") {
      opts.query = need("--query");
    } else if (arg == "--mode") {
      opts.mode = need("--mode");
    } else if (arg == "--threshold") {
      opts.threshold = std::stof(need("--threshold"));
    } else if (arg == "--threads") {
      opts.threads = static_cast<uint32_t>(std::stoul(need("--threads")));
    } else if (arg == "--limit") {
      opts.limit = static_cast<uint32_t>(std::stoul(need("--limit")));
    } else if (arg == "--iterations") {
      opts.iterations = static_cast<uint32_t>(std::stoul(need("--iterations")));
    } else if (arg == "--load-only") {
      opts.load_only = true;
    } else if (arg == "--ingest-only") {
      opts.ingest_only = true;
    } else if (arg == "--print-ids") {
      opts.print_ids = true;
    } else {
      std::fprintf(stderr, "unknown arg: %s\n", arg.c_str());
      return false;
    }
  }
  return true;
}

}  // namespace

int main(int argc, char** argv) {
  if (argc == 1) {
    std::puts("ok");
    return 0;
  }

  Options opts;
  if (!parse_args(argc, argv, opts)) {
    return opts.corpus_path.empty() && opts.query.empty() ? 0 : 1;
  }

  if (opts.corpus_path.empty()) {
    std::fprintf(stderr, "--corpus is required\n");
    return 1;
  }

  const auto docs = poc::load_corpus_json(opts.corpus_path);
  poc::Index index(opts.threads);
  const double ingest_ms = index.set_documents(docs);

  std::printf("docs=%zu bytes=%zu ingest_ms=%.3f\n", index.doc_count(), index.byte_size(),
              ingest_ms);

  if (opts.load_only || opts.ingest_only) {
    return 0;
  }

  if (opts.query.empty()) {
    std::fprintf(stderr, "--query is required for search\n");
    return 1;
  }

  const poc::SearchMode mode = opts.mode == "exact" ? poc::SearchMode::Exact : poc::SearchMode::Bitap;

  std::vector<double> samples;
  poc::SearchResult last;
  for (uint32_t i = 0; i < opts.iterations; ++i) {
    last = index.search(opts.query, mode, opts.threshold, opts.limit, opts.threads);
    samples.push_back(last.search_ms);
  }

  const double p50 = poc::percentile(samples, 0.5);
  const double p95 = poc::percentile(samples, 0.95);

  std::printf("mode=%s threads=%u query=\"%s\" hits=%zu p50_ms=%.3f p95_ms=%.3f\n",
              opts.mode.c_str(), opts.threads, opts.query.c_str(), last.ids.size(), p50, p95);

  if (opts.print_ids) {
    std::printf("ids=");
    for (size_t i = 0; i < last.ids.size(); ++i) {
      if (i > 0) {
        std::printf(",");
      }
      std::printf("%s", last.ids[i].c_str());
    }
    std::printf("\n");
  }

  return 0;
}
