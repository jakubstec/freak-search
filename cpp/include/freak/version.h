#pragma once

namespace freak {

inline constexpr int kEngineAbiVersion = 1;

[[nodiscard]] int engine_abi_version() noexcept;

} // namespace freak
