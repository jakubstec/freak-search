project(FrqSearch)
cmake_minimum_required(VERSION 3.9.0)

set(PACKAGE_NAME FrqSearch)
set(CMAKE_VERBOSE_MAKEFILE ON)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(POC_SRC_DIR ${CMAKE_SOURCE_DIR}/../../poc/src)

add_library(${PACKAGE_NAME} SHARED
  src/main/cpp/cpp-adapter.cpp
  ${POC_SRC_DIR}/normalize.cpp
  ${POC_SRC_DIR}/snapshot.cpp
  ${POC_SRC_DIR}/exact.cpp
  ${POC_SRC_DIR}/bitap_core.cpp
  ${POC_SRC_DIR}/bitap.cpp
  ${POC_SRC_DIR}/pool.cpp
  ${POC_SRC_DIR}/index.cpp
  ${POC_SRC_DIR}/util.cpp
  ../../cpp/HybridFrqIndex.cpp
)

include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/FrqSearch+autolinking.cmake)

include_directories(
  "src/main/cpp"
  "../../cpp"
  "${POC_SRC_DIR}"
  "../nitrogen/generated/shared/c++"
)

set(CMAKE_SHARED_LINKER_FLAGS "${CMAKE_SHARED_LINKER_FLAGS} -Wl,-z,max-page-size=16384")

find_library(LOG_LIB log)

target_link_libraries(
  ${PACKAGE_NAME}
  ${LOG_LIB}
  android
)
