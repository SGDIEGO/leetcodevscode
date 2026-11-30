// lc_harness.hpp - runtime minimo para ejecutar soluciones de LeetCode en local.
//
// Responsabilidad unica: leer los casos de prueba, construir los tipos que
// LeetCode usa en sus firmas y serializar el resultado. NO decide si un caso
// pasa: la comparacion (con tolerancia para doubles y normalizacion de JSON)
// se hace en TypeScript, para poder reportar el diff al usuario.
#pragma once

#include <bits/stdc++.h>

namespace lc {

// ---------------------------------------------------------------------------
// JSON minimo (solo lo que LeetCode serializa: null, bool, numero, string, array)
// ---------------------------------------------------------------------------

struct Json {
  enum Kind { NUL, BOOL, NUM, STR, ARR };

  Kind kind = NUL;
  bool b = false;
  double num = 0;
  std::string str;
  std::vector<Json> arr;

  bool isNull() const { return kind == NUL; }
  bool isArr() const { return kind == ARR; }
  bool isNum() const { return kind == NUM; }
  bool isStr() const { return kind == STR; }
  bool isBool() const { return kind == BOOL; }
};

namespace detail {

struct Parser {
  const char* p;
  const char* e;

  [[noreturn]] void fail(const char* what) const {
    throw std::runtime_error(std::string("lc::json: ") + what);
  }

  void ws() {
    while (p < e && (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')) ++p;
  }

  void expect(const char* lit) {
    size_t n = std::strlen(lit);
    if (static_cast<size_t>(e - p) < n || std::memcmp(p, lit, n) != 0) fail(lit);
    p += n;
  }

  Json value() {
    ws();
    if (p >= e) fail("fin inesperado");
    switch (*p) {
      case 'n': expect("null");  return Json{};
      case 't': { expect("true");  Json j; j.kind = Json::BOOL; j.b = true;  return j; }
      case 'f': { expect("false"); Json j; j.kind = Json::BOOL; j.b = false; return j; }
      case '"': return stringValue();
      case '[': return arrayValue();
      default:  return numberValue();
    }
  }

  Json numberValue() {
    char* end = nullptr;
    double v = std::strtod(p, &end);
    if (end == p) fail("numero invalido");
    p = end;
    Json j;
    j.kind = Json::NUM;
    j.num = v;
    return j;
  }

  static void appendUtf8(std::string& out, unsigned cp) {
    if (cp < 0x80) {
      out.push_back(static_cast<char>(cp));
    } else if (cp < 0x800) {
      out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
      out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else {
      out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
      out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
      out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    }
  }

  Json stringValue() {
    ++p;  // comilla inicial
    Json j;
    j.kind = Json::STR;
    std::string out;
    while (p < e && *p != '"') {
      char c = *p++;
      if (c != '\\') { out.push_back(c); continue; }
      if (p >= e) fail("escape incompleto");
      char esc = *p++;
      switch (esc) {
        case '"':  out.push_back('"');  break;
        case '\\': out.push_back('\\'); break;
        case '/':  out.push_back('/');  break;
        case 'b':  out.push_back('\b'); break;
        case 'f':  out.push_back('\f'); break;
        case 'n':  out.push_back('\n'); break;
        case 'r':  out.push_back('\r'); break;
        case 't':  out.push_back('\t'); break;
        case 'u': {
          if (e - p < 4) fail("\\u incompleto");
          unsigned cp = 0;
          for (int k = 0; k < 4; ++k) {
            char h = *p++;
            cp <<= 4;
            if (h >= '0' && h <= '9') cp |= static_cast<unsigned>(h - '0');
            else if (h >= 'a' && h <= 'f') cp |= static_cast<unsigned>(h - 'a' + 10);
            else if (h >= 'A' && h <= 'F') cp |= static_cast<unsigned>(h - 'A' + 10);
            else fail("\\u invalido");
          }
          appendUtf8(out, cp);
          break;
        }
        default: fail("escape desconocido");
      }
    }
    if (p >= e) fail("string sin cerrar");
    ++p;  // comilla final
    j.str = std::move(out);
    return j;
  }

  Json arrayValue() {
    ++p;  // '['
    Json j;
    j.kind = Json::ARR;
    ws();
    if (p < e && *p == ']') { ++p; return j; }
    while (true) {
      j.arr.push_back(value());
      ws();
      if (p >= e) fail("array sin cerrar");
      if (*p == ',') { ++p; continue; }
      if (*p == ']') { ++p; return j; }
      fail("separador invalido en array");
    }
  }
};

}  // namespace detail

inline Json parse(const std::string& text) {
  detail::Parser parser{text.c_str(), text.c_str() + text.size()};
  Json root = parser.value();
  parser.ws();
  return root;
}

// ---------------------------------------------------------------------------
// Serializacion
// ---------------------------------------------------------------------------

inline std::string quote(const std::string& s) {
  std::string out = "\"";
  for (unsigned char c : s) {
    switch (c) {
      case '"':  out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n";  break;
      case '\r': out += "\\r";  break;
      case '\t': out += "\\t";  break;
      default:
        if (c < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof(buf), "\\u%04x", c);
          out += buf;
        } else {
          out.push_back(static_cast<char>(c));
        }
    }
  }
  out.push_back('"');
  return out;
}

inline std::string dump(int v) { return std::to_string(v); }
inline std::string dump(long v) { return std::to_string(v); }
inline std::string dump(long long v) { return std::to_string(v); }
inline std::string dump(unsigned v) { return std::to_string(v); }
inline std::string dump(unsigned long long v) { return std::to_string(v); }

inline std::string dump(double v) {
  if (v == 0) return "0";
  char buf[64];
  std::snprintf(buf, sizeof(buf), "%.10g", v);
  return buf;
}

inline std::string dump(bool v) { return v ? "true" : "false"; }
inline std::string dump(char c) { return quote(std::string(1, c)); }
inline std::string dump(const char* s) { return quote(s ? s : ""); }
inline std::string dump(const std::string& s) { return quote(s); }

template <class T>
std::string dump(const std::vector<T>& v) {
  std::string out = "[";
  for (size_t i = 0; i < v.size(); ++i) {
    if (i) out.push_back(',');
    out += dump(v[i]);
  }
  out.push_back(']');
  return out;
}

inline std::string dump(const std::vector<bool>& v) {
  std::string out = "[";
  for (size_t i = 0; i < v.size(); ++i) {
    if (i) out.push_back(',');
    out += (v[i] ? "true" : "false");
  }
  out.push_back(']');
  return out;
}

// ---------------------------------------------------------------------------
// Deserializacion de parametros
// ---------------------------------------------------------------------------

inline int to_int(const Json& j) {
  if (!j.isNum()) throw std::runtime_error("se esperaba un entero");
  return static_cast<int>(j.num);
}

inline long long to_long(const Json& j) {
  if (!j.isNum()) throw std::runtime_error("se esperaba un entero");
  return static_cast<long long>(j.num);
}

inline double to_double(const Json& j) {
  if (!j.isNum()) throw std::runtime_error("se esperaba un numero");
  return j.num;
}

inline bool to_bool(const Json& j) {
  if (!j.isBool()) throw std::runtime_error("se esperaba un booleano");
  return j.b;
}

inline std::string to_str(const Json& j) {
  if (!j.isStr()) throw std::runtime_error("se esperaba un string");
  return j.str;
}

inline char to_char(const Json& j) {
  if (j.isStr()) {
    if (j.str.empty()) throw std::runtime_error("caracter vacio");
    return j.str[0];
  }
  throw std::runtime_error("se esperaba un caracter");
}

template <class T, class F>
std::vector<T> to_vec(const Json& j, F conv) {
  if (!j.isArr()) throw std::runtime_error("se esperaba un array");
  std::vector<T> out;
  out.reserve(j.arr.size());
  for (const Json& item : j.arr) out.push_back(conv(item));
  return out;
}

inline std::vector<int> to_int_vec(const Json& j) {
  return to_vec<int>(j, [](const Json& x) { return to_int(x); });
}

inline std::vector<long long> to_long_vec(const Json& j) {
  return to_vec<long long>(j, [](const Json& x) { return to_long(x); });
}

inline std::vector<double> to_double_vec(const Json& j) {
  return to_vec<double>(j, [](const Json& x) { return to_double(x); });
}

inline std::vector<bool> to_bool_vec(const Json& j) {
  return to_vec<bool>(j, [](const Json& x) { return to_bool(x); });
}

inline std::vector<std::string> to_str_vec(const Json& j) {
  return to_vec<std::string>(j, [](const Json& x) { return to_str(x); });
}

inline std::vector<char> to_char_vec(const Json& j) {
  return to_vec<char>(j, [](const Json& x) { return to_char(x); });
}

inline std::vector<std::vector<int>> to_int_mat(const Json& j) {
  return to_vec<std::vector<int>>(j, [](const Json& x) { return to_int_vec(x); });
}

inline std::vector<std::vector<std::string>> to_str_mat(const Json& j) {
  return to_vec<std::vector<std::string>>(j, [](const Json& x) { return to_str_vec(x); });
}

inline std::vector<std::vector<char>> to_char_mat(const Json& j) {
  return to_vec<std::vector<char>>(j, [](const Json& x) { return to_char_vec(x); });
}

inline std::vector<std::vector<double>> to_double_mat(const Json& j) {
  return to_vec<std::vector<double>>(j, [](const Json& x) { return to_double_vec(x); });
}

// ---------------------------------------------------------------------------
// Listas y arboles
//
// Son plantillas porque ListNode/TreeNode los define el snippet del problema.
// La instanciacion ocurre en main.cpp, despues del #include de la solucion.
// ---------------------------------------------------------------------------

template <class T>
T* to_list(const Json& j) {
  if (!j.isArr() || j.arr.empty()) return nullptr;
  T* head = nullptr;
  T* tail = nullptr;
  for (const Json& item : j.arr) {
    T* node = new T();
    node->val = to_int(item);
    if (!head) {
      head = tail = node;
    } else {
      tail->next = node;
      tail = node;
    }
  }
  return head;
}

template <class T>
std::vector<T*> to_list_vec(const Json& j) {
  if (!j.isArr()) throw std::runtime_error("se esperaba un array de listas");
  std::vector<T*> out;
  out.reserve(j.arr.size());
  for (const Json& item : j.arr) out.push_back(to_list<T>(item));
  return out;
}

template <class T>
T* to_tree(const Json& j) {
  if (!j.isArr() || j.arr.empty() || j.arr.front().isNull()) return nullptr;

  std::vector<T*> nodes(j.arr.size(), nullptr);
  for (size_t i = 0; i < j.arr.size(); ++i) {
    if (j.arr[i].isNull()) continue;
    nodes[i] = new T();
    nodes[i]->val = to_int(j.arr[i]);
  }

  size_t child = 1;
  for (size_t i = 0; i < nodes.size() && child < nodes.size(); ++i) {
    if (!nodes[i]) continue;
    nodes[i]->left = nodes[child++];
    if (child < nodes.size()) nodes[i]->right = nodes[child++];
  }
  return nodes[0];
}

template <class T>
std::vector<T*> to_tree_vec(const Json& j) {
  if (!j.isArr()) throw std::runtime_error("se esperaba un array de arboles");
  std::vector<T*> out;
  out.reserve(j.arr.size());
  for (const Json& item : j.arr) out.push_back(to_tree<T>(item));
  return out;
}

template <class T>
std::string dump_list(T* head) {
  std::string out = "[";
  bool first = true;
  for (T* node = head; node; node = node->next) {
    if (!first) out.push_back(',');
    first = false;
    out += std::to_string(node->val);
  }
  out.push_back(']');
  return out;
}

template <class T>
std::string dump_list_vec(const std::vector<T*>& v) {
  std::string out = "[";
  for (size_t i = 0; i < v.size(); ++i) {
    if (i) out.push_back(',');
    out += dump_list<T>(v[i]);
  }
  out.push_back(']');
  return out;
}

template <class T>
std::string dump_tree(T* root) {
  if (!root) return "[]";
  std::vector<std::string> parts;
  std::queue<T*> q;
  q.push(root);
  while (!q.empty()) {
    T* node = q.front();
    q.pop();
    if (!node) {
      parts.push_back("null");
      continue;
    }
    parts.push_back(std::to_string(node->val));
    q.push(node->left);
    q.push(node->right);
  }
  while (!parts.empty() && parts.back() == "null") parts.pop_back();
  std::string out = "[";
  for (size_t i = 0; i < parts.size(); ++i) {
    if (i) out.push_back(',');
    out += parts[i];
  }
  out.push_back(']');
  return out;
}

template <class T>
std::string dump_tree_vec(const std::vector<T*>& v) {
  std::string out = "[";
  for (size_t i = 0; i < v.size(); ++i) {
    if (i) out.push_back(',');
    out += dump_tree<T>(v[i]);
  }
  out.push_back(']');
  return out;
}

// ---------------------------------------------------------------------------
// E/S de casos y resultados
// ---------------------------------------------------------------------------

inline std::vector<std::vector<Json>> read_cases(const std::string& path) {
  std::ifstream in(path, std::ios::binary);
  if (!in) throw std::runtime_error("no se pudo abrir el archivo de casos: " + path);
  std::stringstream buffer;
  buffer << in.rdbuf();
  Json root = parse(buffer.str());
  if (!root.isArr()) throw std::runtime_error("el archivo de casos no es un array");

  std::vector<std::vector<Json>> cases;
  cases.reserve(root.arr.size());
  for (const Json& item : root.arr) {
    if (!item.isArr()) throw std::runtime_error("caso mal formado");
    cases.push_back(item.arr);
  }
  return cases;
}

// Resultados en JSONL, con flush por caso: si el proceso muere (segfault,
// stack overflow) los casos anteriores se conservan y el resto se marca como
// "no ejecutado" en la extension.
class Results {
 public:
  explicit Results(const std::string& path) : out_(path, std::ios::out | std::ios::trunc) {
    if (!out_) throw std::runtime_error("no se pudo escribir el archivo de resultados");
  }

  void emit(int index, const std::string& actual, const std::string& error) {
    out_ << "{\"index\":" << index << ",\"actual\":" << quote(actual)
         << ",\"error\":" << quote(error) << "}\n";
    out_.flush();
  }

 private:
  std::ofstream out_;
};

}  // namespace lc
