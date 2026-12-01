require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "FreakSearch"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/jakubstec/freak-search.git", :tag => "v#{s.version}" }

  # Engine sources only. Tests under cpp/tests stay out of the pod.
  s.source_files = [
    "cpp/src/*.{h,cpp}",
    "cpp/nitro/*.{hpp,cpp}",
  ]
  s.pod_target_xcconfig = {
    "HEADER_SEARCH_PATHS" => "$(inherited) \"$(PODS_TARGET_SRCROOT)/cpp/include\" \"$(PODS_TARGET_SRCROOT)/cpp/nitro\" \"$(PODS_TARGET_SRCROOT)/nitrogen/generated/shared/c++\"",
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
  }

  load "nitrogen/generated/ios/FreakSearch+autolinking.rb"
  add_nitrogen_files(s)

  install_modules_dependencies(s)
end
