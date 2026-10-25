#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace poc {

// ASCII + Latin-1 / Latin Extended-A fold (decision 7).
uint8_t fold_byte(uint8_t b);

void normalize_to_blob(const std::string& input, std::vector<uint8_t>& out);

std::vector<uint8_t> normalize(const std::string& input);

}  // namespace poc
