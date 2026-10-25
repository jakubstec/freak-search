#include <jni.h>
#include "FrqSearchOnLoad.hpp"

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return margelo::nitro::frqsearch::initialize(vm);
}
