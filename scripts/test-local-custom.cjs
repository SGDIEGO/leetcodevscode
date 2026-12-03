// Prueba de integracion del runner local con tests.json: compila de verdad con
// g++ y comprueba etiquetas, comparacion y casos sin salida esperada.
// Ejecuta sobre out/:  npx tsc && node scripts/test-local-custom.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');

class Uri {
  constructor(fsPath) {
    this.fsPath = fsPath;
  }
  static file(fsPath) {
    return new Uri(path.resolve(fsPath));
  }
  static joinPath(base, ...segments) {
    return new Uri(path.join(base.fsPath, ...segments));
  }
  toString() {
    return `file://${this.fsPath.replaceAll('\\', '/')}`;
  }
}

const config = {
  'cpp.compiler': 'C:/msys64/ucrt64/bin/g++.exe',
  'cpp.flags': '-std=gnu++20 -O2 -Wall',
  'cpp.timeoutMs': 5000,
};

const vscodeStub = {
  Uri,
  workspace: {
    fs: {
      async stat(uri) {
        await fs.promises.stat(uri.fsPath);
      },
      async readFile(uri) {
        return fs.promises.readFile(uri.fsPath);
      },
      async writeFile(uri, data) {
        await fs.promises.mkdir(path.dirname(uri.fsPath), { recursive: true });
        await fs.promises.writeFile(uri.fsPath, data);
      },
      async createDirectory(uri) {
        await fs.promises.mkdir(uri.fsPath, { recursive: true });
      },
      async delete(uri) {
        await fs.promises.rm(uri.fsPath, { force: true, recursive: true });
      },
    },
    textDocuments: [],
    getConfiguration: () => ({
      get: (key, fallback) => config[key] ?? fallback,
    }),
  },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return vscodeStub;
  return originalLoad.call(this, request, parent, isMain);
};

const { executeLocal } = require(path.join(__dirname, '..', 'out', 'runner', 'local.js'));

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
    codeSnippets: [],
    topicTags: [],
    isPaidOnly: false,
  };
}

function compilerAvailable() {
  try {
    execFileSync('C:/msys64/ucrt64/bin/g++.exe', ['--version'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-local-custom-'));
  const solutionUri = Uri.file(path.join(dir, 'leetcode', '0020-valid-parentheses', 'solution.cpp'));
  fs.mkdirSync(path.dirname(solutionUri.fsPath), { recursive: true });
  fs.writeFileSync(solutionUri.fsPath, SOLUTION, 'utf8');
  return {
    dir,
    solutionUri,
    context: {
      extensionUri: Uri.file(path.join(__dirname, '..')),
      globalStorageUri: Uri.file(path.join(dir, 'storage')),
    },
  };
}

test('ejecuta ejemplos y tests propios con sus etiquetas', async () => {
  if (!compilerAvailable()) {
    console.log('      (omitido: no hay g++ en C:/msys64/ucrt64/bin)');
    return;
  }

  const { dir, solutionUri, context } = workspace();
  fs.writeFileSync(
    path.join(path.dirname(solutionUri.fsPath), 'tests.json'),
    JSON.stringify([
      { input: ['(('], expected: false },
      { input: ['{}'], expected: true },
      { input: ['{[()]}'] },
    ]),
    'utf8',
  );

  try {
    const execution = await executeLocal(question(), solutionUri, context);
    assert.equal(execution.compileError, undefined);
    assert.equal(execution.cases.length, 6);
    assert.deepEqual(
      execution.cases.map((item) => item.label),
      ['Ejemplo 1', 'Ejemplo 2', 'Ejemplo 3', 'Test 1', 'Test 2', 'Test 3'],
    );
    assert.equal(execution.cases[3].passed, true);
    assert.equal(execution.cases[3].expected, 'false');
    assert.equal(execution.cases[4].passed, true);
    assert.equal(execution.cases[5].kind, 'custom');
    assert.equal(execution.cases[5].expected, undefined);
    assert.equal(execution.cases[5].passed, true);
    assert.match(execution.cases[5].detail, /Obtenido: true/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('un tests.json invalido detiene la ejecucion con un error claro', async () => {
  const { dir, solutionUri, context } = workspace();
  fs.writeFileSync(
    path.join(path.dirname(solutionUri.fsPath), 'tests.json'),
    '[{"input": [}]',
    'utf8',
  );

  try {
    await assert.rejects(
      () => executeLocal(question(), solutionUri, context),
      /tests\.json no es JSON valido/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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
  console.log(failures === 0 ? '\nRunner local con tests OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
