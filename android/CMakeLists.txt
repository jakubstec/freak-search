project(freaksearch)
cmake_minimum_required(VERSION 3.9.0)

set (PACKAGE_NAME freaksearch)
set (CMAKE_VERBOSE_MAKEFILE ON)
set (CMAKE_CXX_STANDARD 20)

# Define C++ library and add all sources
add_library(${PACKAGE_NAME} SHARED
        src/main/cpp/cpp-adapter.cpp
        ../cpp/nitro/HybridFreakIndex.cpp
        ../cpp/src/bitap.cpp
        ../cpp/src/normalize.cpp
        ../cpp/src/pool.cpp
        ../cpp/src/search.cpp
        ../cpp/src/snapshot.cpp
        ../cpp/src/version.cpp
)

# Add Nitrogen specs :)
include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/freaksearch+autolinking.cmake)

# Set up local includes
include_directories(
        "src/main/cpp"
        "../cpp/include"
        "../cpp/nitro"
)

find_library(LOG_LIB log)

# Link all libraries together
target_link_libraries(
        ${PACKAGE_NAME}
        ${LOG_LIB}
        android                                   # <-- Android core
)
