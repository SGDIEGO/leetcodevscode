// Pruebas del generador de harness C++: el codigo generado debe compilar con
// la plantilla oficial de LeetCode (tipos sin std::) y ejecutar los ejemplos.
// Ejecuta sobre out/:  npx tsc && node scripts/test-harness.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { generateHarness, normalizeTypeName } = require(path.join(__dirname, '..', 'out', 'runner', 'cpp', 'harness.js'));

const SOLUTION = `class Solution {
public:
    bool isValid(string s) {
        stack<char> open;
        for (char c : s) {
            if (c == '(' || c == '[' || c == '{') open.push(c);
            else {
                if (open.empty()) return false;
                char top = open.top();
                if ((c == ')' && top != '(') || (c == ']' && top != '[') || (c == '}' && top != '{')) return false;
                open.pop();
            }
        }
        return open.empty();
    }
};
`;

function question() {
  return {
    questionId: '20',
    questionFrontendId: '20',
    title: 'Valid Parentheses',
    titleSlug: 'valid-parentheses',
    difficulty: 'Easy',
    content: '<p>Ejemplos</p>',
    hints: [],
    exampleTestcaseList: ['"()"', '"()[]{}"', '"(]"'],
    metaData: JSON.stringify({
      name: 'isValid',
      params: [{ name: 's', type: 'string' }],
      return: { type: 'boolean' },
    }),
    codeSnippets: [
      {
        langSlug: 'cpp',
        code: 'class Solution {\npublic:\n    bool isValid(string s) {\n        \n    }\n};\n',
      },
    ],
    topicTags: [],
    isPaidOnly: false,
  };
}

function compiler() {
  const candidates = [
    process.env.LEETCODE_CPP,
    'C:/msys64/ucrt64/bin/g++.exe',
    'g++',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ['--version'], { stdio: 'pipe' });
      return candidate;
    } catch {
      // siguiente candidato
    }
  }
  return undefined;
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('el main generado expone la libreria estandar como LeetCode', () => {
  const solutionPath = path.join('C:', 'tmp', 'solution.cpp');
  const harness = generateHarness(question(), solutionPath, SOLUTION);

  const usingIndex = harness.mainCpp.indexOf('using namespace std;');
  const includeIndex = harness.mainCpp.indexOf('#include');
  assert.ok(usingIndex > 0, 'falta using namespace std;');
  assert.ok(
    harness.mainCpp.lastIndexOf('#include', usingIndex) >= includeIndex,
    'el include del harness debe ir antes del using',
  );
  assert.ok(
    harness.mainCpp.indexOf(`#include "${solutionPath.replaceAll('\\', '/')}"`) > usingIndex,
    'la solucion debe incluirse despues del using',
  );
});

test('normaliza los tipos con genericos (list<...>)', () => {
  assert.equal(normalizeTypeName('list<integer>'), 'integer[]');
  assert.equal(normalizeTypeName('list<list<integer>>'), 'integer[][]');
  assert.equal(normalizeTypeName('list<string>'), 'string[]');
  assert.equal(normalizeTypeName('integer[][]'), 'integer[][]');
});

test('anade los casos propios despues de los ejemplos', () => {
  const harness = generateHarness(question(), path.join('C:', 'tmp', 'solution.cpp'), SOLUTION, [
    { input: ['(('], expected: false },
    { input: ['{}'] },
  ]);

  assert.equal(harness.caseCount, 5);
  assert.deepEqual(harness.labels, ['Ejemplo 1', 'Ejemplo 2', 'Ejemplo 3', 'Test 1', 'Test 2']);
  assert.deepEqual(harness.caseKinds, [
    'example',
    'example',
    'example',
    'custom',
    'custom',
  ]);
  assert.deepEqual(JSON.parse(harness.casesJson), [
    ['()'],
    ['()[]{}'],
    ['(]'],
    ['(('],
    ['{}'],
  ]);
  assert.deepEqual(harness.expectations, [undefined, undefined, undefined, 'false', undefined]);
});

test('rechaza casos propios con un numero de argumentos distinto a la firma', () => {
  assert.throws(
    () =>
      generateHarness(question(), path.join('C:', 'tmp', 'solution.cpp'), SOLUTION, [
        { input: ['()', 'extra'] },
      ]),
    /espera 1/,
  );
});

function swapsQuestion() {
  return {
    questionId: '1308',
    questionFrontendId: '1202',
    title: 'Smallest String With Swaps',
    titleSlug: 'smallest-string-with-swaps',
    difficulty: 'Medium',
    content: '<p>Ejemplos</p>',
    hints: [],
    exampleTestcaseList: ['"dcab"\n[[0,3],[1,2]]', '"dcab"\n[[0,3],[1,2],[0,2]]'],
    metaData: JSON.stringify({
      name: 'smallestStringWithSwaps',
      params: [
        { name: 's', type: 'string' },
        { name: 'pairs', type: 'list<list<integer>>' },
      ],
      return: { type: 'string' },
    }),
    codeSnippets: [
      {
        langSlug: 'cpp',
        code: 'class Solution {\npublic:\n    string smallestStringWithSwaps(string s, vector<vector<int>>& pairs) {\n        \n    }\n};\n',
      },
    ],
    topicTags: [],
    isPaidOnly: false,
  };
}

const SWAPS_SOLUTION = `class Solution {
public:
    string smallestStringWithSwaps(string s, vector<vector<int>>& pairs) {
        int n = (int)s.size();
        vector<int> parent(n);
        for (int i = 0; i < n; i++) parent[i] = i;
        function<int(int)> find = [&](int x) { return parent[x] == x ? x : parent[x] = find(parent[x]); };
        for (auto& p : pairs) parent[find(p[0])] = find(p[1]);
        unordered_map<int, vector<char>> groups;
        for (int i = 0; i < n; i++) groups[find(i)].push_back(s[i]);
        for (auto& entry : groups) sort(entry.second.begin(), entry.second.end());
        string res(n, ' ');
        for (int i = 0; i < n; i++) {
            auto& chars = groups[find(i)];
            res[i] = chars.front();
            chars.erase(chars.begin());
        }
        return res;
    }
};
`;

test('soporta list<list<integer>> (Smallest String With Swaps)', () => {
  const gpp = compiler();
  if (!gpp) {
    console.log('      (omitido: no hay g++ en PATH ni en C:/msys64/ucrt64/bin)');
    return;
  }

  const dir = path.join(process.env.TEMP || '.', 'lc-harness-test-swaps');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const solutionPath = path.join(dir, 'solution.cpp').replaceAll('\\', '/');
  fs.writeFileSync(solutionPath, SWAPS_SOLUTION, 'utf8');

  const harness = generateHarness(swapsQuestion(), solutionPath, SWAPS_SOLUTION);
  assert.match(harness.mainCpp, /lc::to_int_mat\(c\.at\(1\)\)/);
  fs.writeFileSync(path.join(dir, 'main.cpp'), harness.mainCpp, 'utf8');
  fs.writeFileSync(path.join(dir, 'cases.json'), harness.casesJson, 'utf8');
  fs.copyFileSync(
    path.join(__dirname, '..', 'lc_harness', 'lc_harness.hpp'),
    path.join(dir, 'lc_harness.hpp'),
  );

  const exe = path.join(dir, 'run.exe');
  let compile;
  try {
    compile = { ok: true, output: execFileSync(gpp, ['main.cpp', '-o', exe, '-O2'], { cwd: dir, encoding: 'utf8' }) };
  } catch (error) {
    compile = { ok: false, output: [error.stdout, error.stderr].filter(Boolean).join('\n') };
  }
  assert.ok(compile.ok, `no compila:\n${compile.output}`);

  execFileSync(exe, [path.join(dir, 'cases.json'), path.join(dir, 'results.jsonl')], { cwd: dir });
  const results = fs
    .readFileSync(path.join(dir, 'results.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  assert.deepEqual(
    results.map((line) => [line.actual, line.error]),
    [
      ['"bacd"', ''],
      ['"abcd"', ''],
    ],
  );
});

test('compila y ejecuta casos propios con g++', () => {
  const gpp = compiler();
  if (!gpp) {
    console.log('      (omitido: no hay g++ en PATH ni en C:/msys64/ucrt64/bin)');
    return;
  }

  const dir = path.join(process.env.TEMP || '.', 'lc-harness-test-custom');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const solutionPath = path.join(dir, 'solution.cpp').replaceAll('\\', '/');
  fs.writeFileSync(solutionPath, SOLUTION, 'utf8');

  const harness = generateHarness(question(), solutionPath, SOLUTION, [
    { input: ['(('], expected: false },
    { input: ['{}'], expected: true },
  ]);
  fs.writeFileSync(path.join(dir, 'main.cpp'), harness.mainCpp, 'utf8');
  fs.writeFileSync(path.join(dir, 'cases.json'), harness.casesJson, 'utf8');
  fs.copyFileSync(
    path.join(__dirname, '..', 'lc_harness', 'lc_harness.hpp'),
    path.join(dir, 'lc_harness.hpp'),
  );

  const exe = path.join(dir, 'run.exe');
  let compile;
  try {
    compile = { ok: true, output: execFileSync(gpp, ['main.cpp', '-o', exe, '-O2'], { cwd: dir, encoding: 'utf8' }) };
  } catch (error) {
    compile = { ok: false, output: [error.stdout, error.stderr].filter(Boolean).join('\n') };
  }
  assert.ok(compile.ok, `no compila:\n${compile.output}`);

  execFileSync(exe, [path.join(dir, 'cases.json'), path.join(dir, 'results.jsonl')], { cwd: dir });
  const results = fs
    .readFileSync(path.join(dir, 'results.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  assert.deepEqual(
    results.map((line) => [line.actual, line.error]),
    [
      ['true', ''],
      ['true', ''],
      ['false', ''],
      ['false', ''],
      ['true', ''],
    ],
  );
  assert.deepEqual(harness.labels.slice(-2), ['Test 1', 'Test 2']);
});

test('compila y ejecuta los ejemplos con g++', () => {
  const gpp = compiler();
  if (!gpp) {
    console.log('      (omitido: no hay g++ en PATH ni en C:/msys64/ucrt64/bin)');
    return;
  }

  const dir = path.join(process.env.TEMP || '.', 'lc-harness-test');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const solutionPath = path.join(dir, 'solution.cpp').replaceAll('\\', '/');
  fs.writeFileSync(solutionPath, SOLUTION, 'utf8');

  const harness = generateHarness(question(), solutionPath, SOLUTION);
  fs.writeFileSync(path.join(dir, 'main.cpp'), harness.mainCpp, 'utf8');
  fs.writeFileSync(path.join(dir, 'cases.json'), harness.casesJson, 'utf8');
  fs.copyFileSync(
    path.join(__dirname, '..', 'lc_harness', 'lc_harness.hpp'),
    path.join(dir, 'lc_harness.hpp'),
  );

  const exe = path.join(dir, 'run.exe');
  let compile;
  try {
    compile = { ok: true, output: execFileSync(gpp, ['main.cpp', '-o', exe, '-O2'], { cwd: dir, encoding: 'utf8' }) };
  } catch (error) {
    compile = { ok: false, output: [error.stdout, error.stderr].filter(Boolean).join('\n') };
  }
  assert.ok(compile.ok, `no compila:\n${compile.output}`);

  execFileSync(exe, [path.join(dir, 'cases.json'), path.join(dir, 'results.jsonl')], { cwd: dir });
  const results = fs
    .readFileSync(path.join(dir, 'results.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  assert.deepEqual(
    results.map((line) => [line.actual, line.error]),
    [
      ['true', ''],
      ['true', ''],
      ['false', ''],
    ],
  );
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`OK    ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`FALLO ${name}\n      ${error.message}`);
    }
  }
  console.log(failures === 0 ? '\nHarness OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
