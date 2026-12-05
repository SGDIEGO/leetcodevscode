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
const diagramImage = require(path.join(__dirname, '..', 'out', 'editor', 'diagram-image.js'));
const zlib = require('node:zlib');

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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

test('inserta una imagen como celda nueva en la pagina', () => {
  const result = diagramImage.insertDiagramImage(
    format.blankDiagram(),
    { dataUri: PNG, width: 320, height: 200 },
    { id: 'img1' },
  );

  assert.ok(result.xml.includes('<mxCell id="img1"'), 'celda nueva');
  assert.ok(result.xml.includes('shape=image'), 'estilo de imagen');
  assert.ok(result.xml.includes('parent="1"'), 'cuelga de la capa por defecto');
  assert.ok(result.xml.includes('image=data:image/png,'), 'sin ;base64 en el estilo');
  assert.ok(!result.xml.includes('image=data:image/png;base64,'), 'el parser de estilos cortaria el URI');
  assert.equal(result.width, 320);
  assert.equal(result.height, 200);
  assert.doesNotThrow(() => format.validateDiagram(result.xml));
  assert.ok(result.xml.includes('<mxGraphModel'), 'conserva la pagina');
});

test('coloca la imagen en el centro de la pagina', () => {
  const result = diagramImage.insertDiagramImage(
    format.blankDiagram(),
    { dataUri: PNG, width: 100, height: 50 },
    { id: 'centered' },
  );

  // Pagina 850x1100: (850-100)/2 = 375, (1100-50)/2 = 525.
  assert.ok(result.xml.includes('x="375" y="525" width="100" height="50"'), result.xml);
  assert.equal(result.x, 375);
  assert.equal(result.y, 525);
});

test('acepta una pagina con otro tamano', () => {
  const xml = format.blankDiagram().replace('pageWidth="850"', 'pageWidth="1200"').replace('pageHeight="1100"', 'pageHeight="600"');
  const result = diagramImage.insertDiagramImage(xml, { dataUri: PNG, width: 100, height: 50 }, { id: 'otro' });
  assert.equal(result.x, 550);
  assert.equal(result.y, 275);
});

test('limita el tamano de la imagen insertada', () => {
  const result = diagramImage.insertDiagramImage(format.blankDiagram(), {
    dataUri: PNG,
    width: 4000,
    height: 3000,
  });
  assert.equal(result.width, 480);
  assert.equal(result.height, 360);
});

test('lee paginas comprimidas de draw.io', () => {
  const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(format.blankDiagram())[0];
  const compressed = zlib
    .deflateRawSync(Buffer.from(encodeURIComponent(model), 'utf8'))
    .toString('base64');
  const xml =
    `<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1">` +
    compressed +
    `</diagram></mxfile>`;

  const result = diagramImage.insertDiagramImage(
    xml,
    { dataUri: PNG, width: 120, height: 80 },
    { id: 'from-compressed' },
  );

  assert.ok(result.xml.includes('<mxGraphModel'), 'descomprime la pagina');
  assert.ok(result.xml.includes('id="from-compressed"'));
  assert.doesNotThrow(() => format.validateDiagram(result.xml));
});

test('evita ids de celda repetidos', () => {
  const xml = format
    .blankDiagram()
    .replace('<mxCell id="1" parent="0" />', '<mxCell id="dup" parent="0" /><mxCell id="1" parent="0" />');

  const result = diagramImage.insertDiagramImage(
    xml,
    { dataUri: PNG, width: 10, height: 10 },
    { id: 'dup' },
  );

  assert.equal(result.cellId, 'dup-2');
  assert.ok(result.xml.includes('id="dup-2"'));
});

test('rechaza imagenes que no son data URIs base64', () => {
  assert.throws(
    () => diagramImage.insertDiagramImage(format.blankDiagram(), { dataUri: 'data:image/png,abc', width: 1, height: 1 }),
    format.DiagramFileError,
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
  console.log(failures === 0 ? '\nDiagrama OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
