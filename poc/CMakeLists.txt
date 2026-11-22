cmake_minimum_required(VERSION 3.16)
project(frq_poc CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

add_library(poc_core
  src/normalize.cpp
  src/snapshot.cpp
  src/exact.cpp
  src/bitap_core.cpp
  src/bitap.cpp
  src/pool.cpp
  src/index.cpp
  src/util.cpp
)

target_include_directories(poc_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/src)

if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
  target_compile_options(poc_core PRIVATE -Wall -Wextra)
  if(CMAKE_BUILD_TYPE STREQUAL "Release")
    target_compile_options(poc_core PRIVATE -O3)
  endif()
endif()

add_executable(poc_bench bench/main.cpp bench/corpus_io.cpp)
target_link_libraries(poc_bench PRIVATE poc_core)
target_include_directories(poc_bench PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/bench)

add_executable(poc_test
  tests/main.cpp
  tests/snapshot_test.cpp
  tests/exact_test.cpp
  tests/bitap_test.cpp
  tests/pool_test.cpp
)
target_include_directories(poc_test PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/tests)
target_link_libraries(poc_test PRIVATE poc_core)

enable_testing()
add_test(NAME poc_test COMMAND poc_test)
