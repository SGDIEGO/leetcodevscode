// Pruebas de la depuracion local: el binario de debug debe conservar simbolos
// y aceptar breakpoints en solution.cpp. Tambien comprueba que el caso elegido
// se aisla en cases.json, igual que hace el comando "Depurar localmente".
// Ejecuta sobre out/:  npx tsc && node scripts/test-debug.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { generateHarness } = require(path.join(__dirname, '..', 'out', 'runner', 'cpp', 'harness.js'));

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

function findTool(envName, candidates) {
  for (const candidate of [process.env[envName], ...candidates].filter(Boolean)) {
    try {
      execFileSync(candidate, ['--version'], { stdio: 'pipe', timeout: 5000 });
      return candidate;
    } catch {
      // siguiente candidato
    }
  }
  return undefined;
}

function gdb(gdbPath, args, cwd) {
  try {
    return {
      ok: true,
      output: execFileSync(gdbPath, args, { cwd, encoding: 'utf8', timeout: 30_000 }),
    };
  } catch (error) {
    return { ok: false, output: [error.stdout, error.stderr].filter(Boolean).join('\n') };
  }
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function prepare() {
  const gpp = findTool('LEETCODE_CPP', ['C:/msys64/ucrt64/bin/g++.exe', 'g++']);
  const debuggerPath = findTool('LEETCODE_GDB', ['C:/msys64/ucrt64/bin/gdb.exe', 'gdb']);
  if (!gpp || !debuggerPath) {
    console.log('      (omitido: hace falta g++ y gdb; define LEETCODE_CPP / LEETCODE_GDB)');
    return undefined;
  }

  const dir = path.join(process.env.TEMP || '.', 'lc-debug-test');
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

  const exe = path.join(dir, 'debug.exe');
  let compile;
  try {
    compile = {
      ok: true,
      output: execFileSync(
        gpp,
        ['main.cpp', '-o', exe, '-std=gnu++20', '-O0', '-g3', '-Wall'],
        { cwd: dir, encoding: 'utf8' },
      ),
    };
  } catch (error) {
    compile = { ok: false, output: [error.stdout, error.stderr].filter(Boolean).join('\n') };
  }

  return { gpp, gdb: debuggerPath, dir, exe, harness, compile };
}

test('compila con -g y gdb ve la funcion de la solucion', () => {
  const env = prepare();
  if (!env) {
    return;
  }
  assert.ok(env.compile.ok, `no compila:\n${env.compile.output}`);

  const info = gdb(env.gdb, ['--batch', '-ex', 'set pagination off', '-ex', 'info functions Solution::isValid', env.exe], env.dir);
  assert.match(info.output, /isValid/, 'gdb no encontro Solution::isValid (¿sin simbolos?)');
});

test('gdb para en un breakpoint de solution.cpp', () => {
  const env = prepare();
  if (!env) {
    return;
  }
  assert.ok(env.compile.ok, `no compila:\n${env.compile.output}`);

  const cases = path.join(env.dir, 'cases.json');
  const results = path.join(env.dir, 'results-bp.jsonl');
  fs.rmSync(results, { force: true });

  const line = SOLUTION.split('\n').findIndex((text) => text.includes('bool isValid')) + 1;
  const bp = gdb(
    env.gdb,
    [
      '--batch',
      '-ex', 'set pagination off',
      '-ex', 'set confirm off',
      '-ex', `break solution.cpp:${line}`,
      '-ex', 'run',
      '-ex', 'bt 1',
      '--args', env.exe, cases, results,
    ],
    env.dir,
  );

  assert.match(bp.output, /Breakpoint 1, .*isValid/, `gdb no se detuvo en el breakpoint:\n${bp.output}`);
});

test('depura un solo ejemplo, no todos', () => {
  const env = prepare();
  if (!env) {
    return;
  }
  assert.ok(env.compile.ok, `no compila:\n${env.compile.output}`);

  const all = JSON.parse(env.harness.casesJson);
  const cases = path.join(env.dir, 'cases-single.json');
  const results = path.join(env.dir, 'results-single.jsonl');
  fs.writeFileSync(cases, JSON.stringify([all[2]]), 'utf8');
  fs.rmSync(results, { force: true });

  execFileSync(env.exe, [cases, results], { cwd: env.dir });

  const lines = fs.readFileSync(results, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].index, lines[0].actual, lines[0].error], [0, 'false', '']);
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
  console.log(failures === 0 ? '\nDepuracion OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
