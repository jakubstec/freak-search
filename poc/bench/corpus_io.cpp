#include "corpus_io.hpp"

#include <fstream>
#include <sstream>
#include <stdexcept>

namespace poc {

namespace {

std::string read_file(const std::string& path) {
  std::ifstream in(path);
  if (!in) {
    throw std::runtime_error("cannot open corpus: " + path);
  }
  std::ostringstream ss;
  ss << in.rdbuf();
  return ss.str();
}

std::string json_unescape(const std::string& raw) {
  std::string out;
  for (size_t i = 0; i < raw.size(); ++i) {
    if (raw[i] == '\\' && i + 1 < raw.size()) {
      const char c = raw[++i];
      if (c == 'n') {
        out.push_back('\n');
      } else if (c == 't') {
        out.push_back('\t');
      } else if (c == 'r') {
        out.push_back('\r');
      } else if (c == '"' || c == '\\' || c == '/') {
        out.push_back(c);
      } else {
        out.push_back(c);
      }
    } else {
      out.push_back(raw[i]);
    }
  }
  return out;
}

std::string extract_string(const std::string& json, const std::string& key, size_t& pos) {
  const std::string needle = "\"" + key + "\"";
  pos = json.find(needle, pos);
  if (pos == std::string::npos) {
    return {};
  }
  pos = json.find(':', pos);
  if (pos == std::string::npos) {
    return {};
  }
  pos = json.find('"', pos);
  if (pos == std::string::npos) {
    return {};
  }
  const size_t start = pos + 1;
  size_t end = start;
  while (end < json.size()) {
    if (json[end] == '"' && json[end - 1] != '\\') {
      break;
    }
    ++end;
  }
  pos = end + 1;
  return json_unescape(json.substr(start, end - start));
}

}  // namespace

std::vector<Document> load_corpus_json(const std::string& path) {
  const std::string json = read_file(path);
  std::vector<Document> docs;

  size_t pos = 0;
  while (true) {
  const size_t obj = json.find('{', pos);
    if (obj == std::string::npos) {
      break;
    }
    size_t scan = obj;
    Document doc;
    doc.id = extract_string(json, "id", scan);
    doc.name = extract_string(json, "name", scan);
    doc.email = extract_string(json, "email", scan);
    if (!doc.id.empty() && !doc.name.empty()) {
      docs.push_back(doc);
    }
    pos = json.find('}', obj);
    if (pos == std::string::npos) {
      break;
    }
    ++pos;
  }

  return docs;
}

}  // namespace poc
