// Pruebas del diagrama de draw.io: plantilla, validacion, data URIs y
// lectura/escritura de diagram.drawio junto a solution.cpp.
// Ejecuta sobre out/:  npx tsc && node scripts/test-diagram.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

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
}

const vscodeStub = {
  Uri,
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: () => ({ get: (_key, fallback) => fallback }),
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
    },
  },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return vscodeStub;
  return originalLoad.call(this, request, parent, isMain);
};

const format = require(path.join(__dirname, '..', 'out', 'editor', 'diagram-format.js'));
const diagram = require(path.join(__dirname, '..', 'out', 'editor', 'diagram.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('la plantilla es un mxfile valido', () => {
  const xml = format.blankDiagram();
  assert.ok(format.isDiagramXml(xml));
  assert.doesNotThrow(() => format.validateDiagram(xml));
});

test('rechaza contenido que no es un diagrama de draw.io', () => {
  assert.equal(format.isDiagramXml('<p>hola</p>'), false);
  assert.equal(format.isDiagramXml('texto plano'), false);
  assert.throws(() => format.validateDiagram('texto plano'), format.DiagramFileError);
});

test('decodifica un PNG en base64', () => {
  const bytes = format.dataUriToBuffer('data:image/png;base64,iVBORw0KGgo=');
  assert.deepEqual(bytes, Buffer.from('iVBORw0KGgo=', 'base64'));
});

test('decodifica un SVG en texto', () => {
  const bytes = format.dataUriToBuffer('data:image/svg+xml,%3Csvg%3E%3C/svg%3E');
  assert.equal(bytes.toString('utf8'), '<svg></svg>');
});

test('rechaza data URIs invalidos', () => {
  assert.throws(() => format.dataUriToBuffer('iVBORw0KGgo='), format.DiagramFileError);
});

test('nombra las exportaciones soportadas', () => {
  assert.equal(format.exportFileName('png'), 'diagram.png');
  assert.equal(format.exportFileName('SVG'), 'diagram.svg');
  assert.equal(format.exportFileName('xml'), 'diagram.drawio');
  assert.equal(format.exportFileName('xmlpng'), 'diagram.png');
  assert.equal(format.exportFileName('xmlsvg'), 'diagram.svg');
  assert.equal(format.exportFileName('pdf'), undefined);
});

test('lee, escribe y exporta diagram.drawio en la carpeta del problema', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-diagram-'));
  vscodeStub.workspace.workspaceFolders = [{ uri: Uri.file(dir) }];
  const question = { questionFrontendId: '20', titleSlug: 'valid-parentheses' };

  try {
    const uri = diagram.diagramUri(question);
    assert.equal(
      uri.fsPath,
      path.join(dir, 'leetcode', '0020-valid-parentheses', 'diagram.drawio'),
    );

    assert.equal(await diagram.readDiagram(uri), format.blankDiagram());

    const xml = format.blankDiagram();
    await diagram.writeDiagram(uri, xml);
    assert.equal(await diagram.readDiagram(uri), xml);

    const png = await diagram.writeDiagramExport(
      uri,
      'png',
      'data:image/png;base64,iVBORw0KGgo=',
    );
    assert.equal(png.fsPath, path.join(path.dirname(uri.fsPath), 'diagram.png'));
    assert.deepEqual(fs.readFileSync(png.fsPath), Buffer.from('iVBORw0KGgo=', 'base64'));

    const exportedXml = await diagram.writeDiagramExport(uri, 'xml', xml);
    assert.equal(exportedXml.fsPath, uri.fsPath);
    assert.equal(fs.readFileSync(uri.fsPath, 'utf8'), xml);

    const editablePng = await diagram.writeDiagramExport(
      uri,
      'xmlpng',
      'data:image/png;base64,iVBORw0KGgo=',
    );
    assert.equal(editablePng.fsPath, path.join(path.dirname(uri.fsPath), 'diagram.png'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('un diagram.drawio invalido no se sobrescribe', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-diagram-bad-'));
  vscodeStub.workspace.workspaceFolders = [{ uri: Uri.file(dir) }];
  const question = { questionFrontendId: '20', titleSlug: 'valid-parentheses' };

  try {
    const uri = diagram.diagramUri(question);
    fs.mkdirSync(path.dirname(uri.fsPath), { recursive: true });
    fs.writeFileSync(uri.fsPath, 'no es un diagrama', 'utf8');

    await assert.rejects(() => diagram.readDiagram(uri), format.DiagramFileError);
    await assert.rejects(() => diagram.writeDiagram(uri, 'tampoco'), format.DiagramFileError);
    assert.equal(fs.readFileSync(uri.fsPath, 'utf8'), 'no es un diagrama');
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
  console.log(failures === 0 ? '\nDiagrama OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
