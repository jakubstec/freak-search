#include <doctest/doctest.h>

#include <freak/version.h>

TEST_CASE("core library links and exposes ABI version") {
  CHECK(freak::engine_abi_version() == freak::kEngineAbiVersion);
}
