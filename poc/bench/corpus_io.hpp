#pragma once

#include <string>
#include <vector>

#include "snapshot.hpp"

namespace poc {

std::vector<Document> load_corpus_json(const std::string& path);

}  // namespace poc
