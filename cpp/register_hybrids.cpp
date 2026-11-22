#include <NitroModules/HybridObjectRegistry.hpp>
#include <type_traits>

#include "HybridFrqIndex.hpp"

namespace margelo::nitro::frqsearch {

void registerFrqHybrids() {
  using namespace margelo::nitro;

  HybridObjectRegistry::registerHybridObjectConstructor(
      "FrqIndex",
      []() -> std::shared_ptr<HybridObject> {
        static_assert(std::is_default_constructible_v<HybridFrqIndex>,
                      "HybridFrqIndex must be default-constructible for autolinking.");
        return std::make_shared<HybridFrqIndex>();
      });
}

}  // namespace margelo::nitro::frqsearch
