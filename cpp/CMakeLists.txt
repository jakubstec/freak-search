cmake_minimum_required(VERSION 3.22)

project(freak_search_cpp VERSION 0.1.0 LANGUAGES CXX)

option(FREAK_BUILD_TESTS "Build C++ unit tests" ${PROJECT_IS_TOP_LEVEL})
option(FREAK_WARNINGS_AS_ERRORS "Treat compiler warnings as errors" ${PROJECT_IS_TOP_LEVEL})
set(FREAK_SANITIZE "none" CACHE STRING "Sanitizer mode: none, asan, tsan")
set_property(CACHE FREAK_SANITIZE PROPERTY STRINGS none asan tsan)

set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

add_library(freak_flags INTERFACE)

if(MSVC)
  target_compile_options(freak_flags INTERFACE /W4 $<$<BOOL:${FREAK_WARNINGS_AS_ERRORS}>:/WX>)
else()
  target_compile_options(freak_flags INTERFACE
    -Wall
    -Wextra
    -Wpedantic
    -Wconversion
    -Wsign-conversion
    $<$<BOOL:${FREAK_WARNINGS_AS_ERRORS}>:-Werror>
  )
endif()

if(FREAK_SANITIZE STREQUAL "asan")
  target_compile_options(freak_flags INTERFACE
    -O1
    -g
    -fno-omit-frame-pointer
    -fsanitize=address,undefined
    -fno-sanitize-recover=all
  )
  target_link_options(freak_flags INTERFACE
    -fsanitize=address,undefined
    -fno-sanitize-recover=all
  )
elseif(FREAK_SANITIZE STREQUAL "tsan")
  target_compile_options(freak_flags INTERFACE
    -O1
    -g
    -fno-omit-frame-pointer
    -fsanitize=thread
    -fno-sanitize-recover=all
  )
  target_link_options(freak_flags INTERFACE
    -fsanitize=thread
    -fno-sanitize-recover=all
  )
elseif(NOT FREAK_SANITIZE STREQUAL "none")
  message(FATAL_ERROR "Unsupported FREAK_SANITIZE='${FREAK_SANITIZE}'. Expected none, asan, or tsan.")
endif()

find_package(Threads REQUIRED)

add_library(freak_core STATIC
  src/bitap.cpp
  src/normalize.cpp
  src/pool.cpp
  src/search.cpp
  src/snapshot.cpp
  src/version.cpp
)
target_include_directories(freak_core PUBLIC
  "${CMAKE_CURRENT_SOURCE_DIR}/include"
)
target_compile_features(freak_core PUBLIC cxx_std_20)
set_target_properties(freak_core PROPERTIES
  CXX_EXTENSIONS OFF
  POSITION_INDEPENDENT_CODE ON
)
target_link_libraries(freak_core
  PUBLIC Threads::Threads
  PRIVATE freak_flags
)

if(FREAK_BUILD_TESTS)
  enable_testing()

  include(FetchContent)
  if(CMAKE_VERSION VERSION_GREATER_EQUAL "3.24")
    cmake_policy(SET CMP0135 NEW)
  endif()
  FetchContent_Declare(
    doctest
    URL https://github.com/doctest/doctest/archive/refs/tags/v2.5.3.tar.gz
    URL_HASH SHA256=174ebc4e769928959614789c5b4e9c3d0a0f81a62bb608756b127bfebfb21331
  )
  set(DOCTEST_NO_INSTALL ON CACHE BOOL "" FORCE)
  set(DOCTEST_WITH_MAIN_IN_STATIC_LIB OFF CACHE BOOL "" FORCE)
  FetchContent_MakeAvailable(doctest)

  get_target_property(_doctest_inc doctest INTERFACE_INCLUDE_DIRECTORIES)
  set_target_properties(doctest PROPERTIES
    INTERFACE_SYSTEM_INCLUDE_DIRECTORIES "${_doctest_inc}"
  )

  FetchContent_Declare(
    nlohmann_json
    URL https://github.com/nlohmann/json/releases/download/v3.11.3/json.tar.xz
    URL_HASH SHA256=d6c65aca6b1ed68e7a182f4757257b107ae403032760ed6ef121c9d55e81757d
  )
  set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
  set(JSON_Install OFF CACHE BOOL "" FORCE)
  set(JSON_SystemInclude ON CACHE BOOL "" FORCE)
  FetchContent_MakeAvailable(nlohmann_json)

  add_executable(freak_tests
    tests/bitap_chunks_test.cpp
    tests/bitap_core_test.cpp
    tests/bitap_matches_test.cpp
    tests/bridge_options_test.cpp
    tests/cancel_test.cpp
    tests/normalize_test.cpp
    tests/pool_test.cpp
    tests/search_results_test.cpp
    tests/search_score_test.cpp
    tests/snapshot_test.cpp
    tests/staged_documents_test.cpp
    tests/test_main.cpp
    tests/smoke_test.cpp
  )
  set_target_properties(freak_tests PROPERTIES CXX_EXTENSIONS OFF)
  target_compile_definitions(freak_tests PRIVATE
    FREAK_FIXTURES_DIR="${CMAKE_CURRENT_SOURCE_DIR}/tests/fixtures"
  )
  target_include_directories(freak_tests PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/nitro"
  )
  target_link_libraries(freak_tests PRIVATE
    freak_core
    freak_flags
    doctest::doctest
    nlohmann_json::nlohmann_json
  )

  add_test(NAME freak_tests COMMAND freak_tests)

  # Separate binary: it replaces global operator new to count allocations.
  add_executable(freak_bitap_alloc_test tests/bitap_alloc_test.cpp)
  set_target_properties(freak_bitap_alloc_test PROPERTIES CXX_EXTENSIONS OFF)
  target_link_libraries(freak_bitap_alloc_test PRIVATE
    freak_core
    freak_flags
    doctest::doctest
  )

  add_test(NAME bitap_alloc COMMAND freak_bitap_alloc_test)
endif()
