// Pruebas de la carpeta de solucion y su migracion (ID interno -> visible).
// Ejecuta sobre out/:  npx tsc && node scripts/test-workspace.cjs
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

// --- sistema de archivos en memoria ---------------------------------------
const files = new Map(); // fsPath -> string (archivo) | 'dir'
let failRename = false;

const norm = (value) => value.replace(/\\/g, '/').replace(/\/+$/, '');

class Uri {
  constructor(fsPath) {
    this.fsPath = norm(fsPath);
    this.scheme = 'file';
    this.path = this.fsPath;
  }
  static joinPath(base, ...parts) {
    return new Uri([base.fsPath, ...parts].join('/'));
  }
  static file(value) {
    return new Uri(value);
  }
  toString() {
    return `file:///${this.fsPath}`;
  }
}

const fsStub = {
  async stat(uri) {
    if (!files.has(norm(uri.fsPath))) {
      throw new Error('ENOENT');
    }
    return { type: files.get(norm(uri.fsPath)) === 'dir' ? 2 : 1 };
  },
  async createDirectory(uri) {
    files.set(norm(uri.fsPath), 'dir');
  },
  async writeFile(uri, data) {
    files.set(norm(uri.fsPath), Buffer.from(data).toString('utf8'));
  },
  async readFile(uri) {
    return Buffer.from(files.get(norm(uri.fsPath)) ?? '', 'utf8');
  },
  async rename(from, to) {
    if (failRename) {
      throw new Error('EBUSY');
    }
    const source = norm(from.fsPath);
    const target = norm(to.fsPath);
    if (!files.has(source)) {
      throw new Error('ENOENT');
    }
    if (files.has(target)) {
      throw new Error('EEXIST');
    }
    // Mueve la carpeta y todo su contenido.
    for (const key of [...files.keys()]) {
      if (key === source || key.startsWith(`${source}/`)) {
        const moved = target + key.slice(source.length);
        files.set(moved, files.get(key));
        files.delete(key);
      }
    }
  },
};

const vscodeStub = {
  Uri,
  RelativePattern: class {},
  workspace: {
    workspaceFolders: [{ uri: new Uri('C:/ws') }],
    getConfiguration: () => ({ get: (_key, fallback) => fallback }),
    fs: fsStub,
    findFiles: async () => [],
  },
  window: { activeTextEditor: undefined },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return vscodeStub;
  if (request.endsWith('api/graphql')) return { getQuestion: async () => ({}) };
  return originalLoad.call(this, request, parent, isMain);
};

const ws = require(path.join(__dirname, '..', 'out', 'editor', 'workspace.js'));

function question(questionId, questionFrontendId, slug = 'ugly-number-iii') {
  return {
    questionId,
    questionFrontendId,
    titleSlug: slug,
    title: 'Ugly Number III',
    codeSnippets: [{ langSlug: 'cpp', code: '// plantilla' }],
    exampleTestcaseList: [],
    metaData: '{}',
    hints: [],
    content: '',
    difficulty: 'Medium',
    topicTags: [],
    isPaidOnly: false,
  };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('problema normal: carpeta con el unico ID', async () => {
  const result = await ws.ensureSolution(question('1', '1', 'two-sum'));
  assert.equal(result.created, true);
  assert.match(result.uri.fsPath, /leetcode\/0001-two-sum\/solution\.cpp$/);
});

test('migra la carpeta antigua al abrir el problema', async () => {
  files.set('C:/ws/leetcode/1307-ugly-number-iii', 'dir');
  files.set('C:/ws/leetcode/1307-ugly-number-iii/solution.cpp', 'mi codigo');

  const result = await ws.ensureSolution(question('1307', '1201'));

  assert.equal(result.created, false, 'no debe crear una plantilla nueva');
  assert.match(result.uri.fsPath, /leetcode\/1201-ugly-number-iii\/solution\.cpp$/);
  assert.equal(files.get('C:/ws/leetcode/1201-ugly-number-iii/solution.cpp'), 'mi codigo');
  assert.equal(files.has('C:/ws/leetcode/1307-ugly-number-iii'), false, 'la antigua se movio');
});

test('no migra si la carpeta nueva ya existe', async () => {
  files.set('C:/ws/leetcode/1307-ugly-number-iii', 'dir');
  files.set('C:/ws/leetcode/1307-ugly-number-iii/solution.cpp', 'viejo');
  files.set('C:/ws/leetcode/1201-ugly-number-iii', 'dir');
  files.set('C:/ws/leetcode/1201-ugly-number-iii/solution.cpp', 'nuevo');

  const result = await ws.ensureSolution(question('1307', '1201'));

  assert.match(result.uri.fsPath, /1201-ugly-number-iii/);
  assert.equal(files.get('C:/ws/leetcode/1201-ugly-number-iii/solution.cpp'), 'nuevo');
  assert.equal(files.get('C:/ws/leetcode/1307-ugly-number-iii/solution.cpp'), 'viejo');
});

test('si el renombrado falla, sigue usando la carpeta antigua', async () => {
  files.set('C:/ws/leetcode/1307-ugly-number-iii', 'dir');
  files.set('C:/ws/leetcode/1307-ugly-number-iii/solution.cpp', 'mi codigo');
  failRename = true;

  const result = await ws.ensureSolution(question('1307', '1201'));

  assert.equal(result.created, false);
  assert.match(result.uri.fsPath, /1307-ugly-number-iii\/solution\.cpp$/);
  assert.equal(files.get('C:/ws/leetcode/1307-ugly-number-iii/solution.cpp'), 'mi codigo');
  failRename = false;
});

test('sin carpetas crea la nueva con la plantilla', async () => {
  const result = await ws.ensureSolution({
    ...question('1307', '1201'),
    codeSnippets: [{ langSlug: 'cpp', code: '// hola' }],
  });

  assert.equal(result.created, true);
  assert.match(result.uri.fsPath, /leetcode\/1201-ugly-number-iii\/solution\.cpp$/);
  assert.equal(files.get('C:/ws/leetcode/1201-ugly-number-iii/solution.cpp'), '// hola');
});

test('el slug se sigue extrayendo de la ruta', () => {
  assert.equal(ws.slugFromPath('C:\\ws\\leetcode\\1201-ugly-number-iii\\solution.cpp'), 'ugly-number-iii');
  assert.equal(ws.slugFromPath('/ws/leetcode/0001-two-sum/solution.cpp'), 'two-sum');
  assert.equal(ws.slugFromPath('/ws/otros/archivo.cpp'), undefined);
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    files.clear();
    failRename = false;
    try {
      await fn();
      console.log(`OK    ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`FALLO ${name}\n      ${error.message}`);
    }
  }
  console.log(failures === 0 ? '\nWorkspace OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
