// Pruebas del panel del enunciado con `vscode` simulado.
// Ejecuta sobre out/:  npx tsc && node scripts/test-webview.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const fake = {
  panel: undefined,
  messageHandler: undefined,
  commands: [],
  posted: [],
  reads: 0,
  stats: 0,
};

const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-webview-'));

const vscodeStub = {
  ViewColumn: { Beside: -2 },
  Uri: {
    file: (fsPath) => ({ fsPath: path.resolve(fsPath) }),
    parse: (value) => ({ scheme: value.split(':')[0], value }),
    joinPath: (base, ...segments) => ({
      fsPath: path.join(base.fsPath, ...segments),
    }),
  },
  window: {
    createWebviewPanel: (_viewType, _title, _column, _options) => {
      const panel = {
        title: '',
        webview: {
          html: '',
          postMessage: (message) => {
            fake.posted.push(message);
            return Promise.resolve(true);
          },
          onDidReceiveMessage: (handler) => {
            fake.messageHandler = handler;
            return { dispose: () => {} };
          },
        },
        onDidDispose: () => ({ dispose: () => {} }),
        reveal: () => {},
      };
      fake.panel = panel;
      return panel;
    },
    showErrorMessage: async () => undefined,
    showInformationMessage: async () => undefined,
  },
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: (section) => ({
      get: (key, fallback) =>
        section === 'leetcode' && key === 'workspace.folder' ? 'leetcode' : fallback,
    }),
    asRelativePath: (uri) => uri.fsPath,
    fs: {
      async stat(uri) {
        fake.stats += 1;
        await fs.promises.stat(uri.fsPath);
      },
      async readFile(uri) {
        fake.reads += 1;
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
  commands: {
    executeCommand: async (command, slug) => {
      fake.commands.push({ command, slug });
    },
  },
  env: {
    openExternal: async () => true,
  },
};

vscodeStub.workspace.workspaceFolders = [{ uri: vscodeStub.Uri.file(workspaceDir) }];

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return vscodeStub;
  return originalLoad.call(this, request, parent, isMain);
};

const statement = require(path.join(__dirname, '..', 'out', 'webview', 'statement.js'));
const clipboardImage = require(path.join(__dirname, '..', 'out', 'editor', 'clipboard-image.js'));

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let clipboardResult = { dataUri: PNG, width: 100, height: 50 };
let clipboardError;
clipboardImage.readClipboardImage = async () => {
  if (clipboardError) throw clipboardError;
  return clipboardResult;
};

function question(overrides = {}) {
  return {
    questionId: '1307',
    questionFrontendId: '1201',
    title: 'Ugly Number III',
    titleSlug: 'ugly-number-iii',
    difficulty: 'Medium',
    content: '<p>Enunciado</p>',
    hints: [],
    exampleTestcaseList: [],
    metaData: '{}',
    codeSnippets: [],
    topicTags: [{ name: 'Math', slug: 'math' }],
    isPaidOnly: false,
    ...overrides,
  };
}

/** Pinta el panel de forma sincrona, como hace la extension al abrir un problema. */
function captureHtml(q = question()) {
  statement.StatementPanel.show(q);
  return fake.panel.webview.html;
}

/** Simula que la webview pide el diagrama al abrir su pestana. */
async function loadDiagram(slug) {
  fake.posted.length = 0;
  await fake.messageHandler({ type: 'loadDiagram', slug });
  return fake.posted.find((m) => m.type === 'diagramData' || m.type === 'diagramError');
}

function problemDir(id, slug) {
  return path.join(workspaceDir, 'leetcode', `${id}-${slug}`);
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('la barra tiene seis botones de accion', () => {
  const html = captureHtml();
  const actions = [...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(actions, ['open', 'local', 'debug', 'addtest', 'run', 'submit']);
});

test('cada boton es un icono con etiqueta y tooltip', () => {
  const html = captureHtml();
  for (const action of ['open', 'local', 'debug', 'addtest', 'run', 'submit']) {
    const button = new RegExp(`<button class="icon" data-action="${action}"([^>]*)>`).exec(html);
    assert.ok(button, `falta el boton ${action}`);
    const attrs = button[1];
    assert.match(attrs, /aria-label="[^"]+"/, `sin aria-label en ${action}`);
    assert.match(attrs, /data-tip="[^"]+"/, `sin tooltip en ${action}`);
    assert.ok(!attrs.includes('title='), 'el tooltip nativo duplicaria el personalizado');
  }
  assert.ok(!/>(Abrir archivo|Probar local|Enviar)</.test(html), 'no debe quedar texto de boton');
});

test('los iconos son SVG en linea con el color del tema', () => {
  const html = captureHtml();
  const icons = [...html.matchAll(/<svg viewBox="0 0 24 24"[^>]*stroke="currentColor"/g)];
  assert.equal(icons.length, 7, 'seis acciones y el boton de pegar imagen');
  assert.ok(html.includes('data-tip="Añadir test: crea un caso propio'), 'tooltip de Añadir test');
  assert.ok(html.includes('data-tip="Enviar: envía la solución'), 'tooltip de Enviar');
});

test('el panel tiene pestanas de enunciado y diagrama', () => {
  const html = captureHtml();
  assert.match(html, /role="tablist"/);
  assert.match(html, /data-tab="statement"/);
  assert.match(html, /data-tab="diagram"/);
  assert.match(html, /id="statement-view"/);
  assert.match(html, /id="diagram-view"/);
});

test('el diagrama usa el iframe oficial de draw.io', () => {
  const html = captureHtml();
  assert.match(html, /frame-src https:\/\/embed\.diagrams\.net/);
  assert.ok(html.includes('https://embed.diagrams.net/?embed=1&proto=json'));
  assert.ok(html.includes('useInternalClipboard: true'), 'portapapeles interno');
  assert.ok(html.includes('suppressNewWindows: true'), 'sin ventanas emergentes');
  assert.ok(html.includes("action: 'load'"), 'accion load');
  assert.ok(html.includes('autosave: 1'), 'autoguardado');
});

test('el diagrama ofrece pegar imagenes con Ctrl+Shift+V', () => {
  const html = captureHtml();
  assert.ok(html.includes('id="paste-image"'), 'boton de pegar');
  assert.ok(html.includes('Pegar imagen del portapapeles (Ctrl+Shift+V)'), 'tooltip del atajo');
  assert.ok(html.includes('passThroughKeys'), 'atajo dentro del iframe');
  assert.ok(html.includes("command: 'pasteImage'"), 'comando reenviado al panel');
  assert.ok(html.includes("action: 'getDiff'"), 'pide el XML actual antes de fusionar');
  assert.ok(html.includes("action: 'merge'"), 'fusiona sin recargar el diagrama');
});

test('el script del panel es JavaScript valido', () => {
  const html = captureHtml();
  const match = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, 'falta el script del panel');
  assert.doesNotThrow(() => new Function(match[1]));
});

test('show pinta el enunciado de inmediato, sin leer el diagrama', () => {
  fake.reads = 0;
  fake.stats = 0;
  const q = question({ titleSlug: 'lazy-test' });
  const result = statement.StatementPanel.show(q);

  assert.equal(result, undefined, 'show debe ser sincrona');
  assert.equal(fake.reads, 0, 'no debe leer diagram.drawio al abrir');
  assert.equal(fake.stats, 0, 'no debe consultar el diagrama al abrir');
  assert.ok(fake.panel.webview.html.includes('<div class="content">'));
  assert.ok(!/<iframe[\s>]/i.test(fake.panel.webview.html), 'el iframe no se crea al abrir');
});

test('el diagrama se carga solo cuando la webview lo pide', async () => {
  captureHtml(question({ titleSlug: 'on-demand' }));
  fake.posted.length = 0;
  assert.deepEqual(fake.posted, [], 'no debe enviarse nada sin pedirlo');

  const reply = await loadDiagram('on-demand');
  assert.equal(reply.type, 'diagramData');
  assert.equal(reply.slug, 'on-demand');
  assert.ok(reply.xml.includes('<mxfile'), 'devuelve la plantilla vacia');
});

test('un diagrama invalido responde con error y no toca el enunciado', async () => {
  const dir = problemDir('9999', 'bad-diagram');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'diagram.drawio'), 'no es un diagrama', 'utf8');

  const html = captureHtml(
    question({
      questionId: '9999',
      questionFrontendId: '9999',
      title: 'Bad Diagram',
      titleSlug: 'bad-diagram',
    }),
  );

  const reply = await loadDiagram('bad-diagram');
  assert.equal(reply.type, 'diagramError');
  assert.match(reply.message, /no es un XML de draw\.io valido/);
  assert.ok(html.includes('<div class="content">'), 'el enunciado sigue pintado');
  assert.ok(html.includes('Enunciado'));
});

test('ignora peticiones de un slug que ya no esta abierto', async () => {
  captureHtml(question({ titleSlug: 'stale-test' }));
  fake.posted.length = 0;

  await fake.messageHandler({ type: 'loadDiagram', slug: 'otro-problema' });
  assert.deepEqual(fake.posted, []);
});

test('un </script> dentro del diagrama no se inyecta en el HTML', async () => {
  const dir = problemDir('9999', 'xss-test');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'diagram.drawio'),
    '<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1"><mxGraphModel><root>' +
      '<mxCell id="0"/><mxCell id="1" parent="0"/>' +
      '<mxCell id="2" value="</script><img src=x onerror=alert(1)>" vertex="1" parent="1"/>' +
      '</root></mxGraphModel></diagram></mxfile>',
    'utf8',
  );

  const html = captureHtml(
    question({
      questionId: '9999',
      questionFrontendId: '9999',
      title: 'XSS',
      titleSlug: 'xss-test',
    }),
  );

  assert.equal((html.match(/<\/script>/g) ?? []).length, 1);
  assert.ok(!html.includes('</script><img'), 'el XML no viaja dentro del HTML');

  const reply = await loadDiagram('xss-test');
  assert.equal(reply.type, 'diagramData');
  assert.ok(reply.xml.includes('</script><img'), 'el XML viaja como dato, no como HTML');
});

test('las acciones siguen llegando a los comandos', async () => {
  fake.commands.length = 0;
  captureHtml(question({ titleSlug: 'commands-test' }));
  assert.equal(typeof fake.messageHandler, 'function');

  const expected = {
    open: 'leetcode.openFile',
    local: 'leetcode.runLocal',
    debug: 'leetcode.debugLocal',
    addtest: 'leetcode.addTestCase',
    run: 'leetcode.runRemote',
    submit: 'leetcode.submit',
  };
  for (const [type, command] of Object.entries(expected)) {
    await fake.messageHandler({ type, slug: 'commands-test' });
    assert.deepEqual(fake.commands.at(-1), { command, slug: 'commands-test' });
  }
});

test('pegar imagen devuelve el data URI del portapapeles', async () => {
  captureHtml(question({ titleSlug: 'paste-test' }));
  fake.posted.length = 0;
  clipboardError = undefined;
  clipboardResult = { dataUri: PNG, width: 100, height: 50 };

  await fake.messageHandler({ type: 'pasteImage', slug: 'paste-test' });
  const reply = fake.posted.find((m) => m.type === 'clipboardImage');
  assert.ok(reply, 'responde con la imagen');
  assert.equal(reply.dataUri, PNG);
  assert.equal(reply.width, 100);
  assert.equal(reply.height, 50);
});

test('un portapapeles vacio responde con un error legible', async () => {
  captureHtml(question({ titleSlug: 'paste-error' }));
  fake.posted.length = 0;
  clipboardError = new Error('No hay ninguna imagen en el portapapeles.');

  await fake.messageHandler({ type: 'pasteImage', slug: 'paste-error' });
  const reply = fake.posted.find((m) => m.type === 'pasteImageError');
  assert.ok(reply);
  assert.match(reply.message, /No hay ninguna imagen/);
  clipboardError = undefined;
});

test('insertDiagramImage devuelve el XML listo para merge', async () => {
  captureHtml(question({ titleSlug: 'insert-test' }));
  fake.posted.length = 0;

  const xml =
    '<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1">' +
    '<mxGraphModel dx="800" dy="600" grid="1" pageScale="1" pageWidth="850" pageHeight="1100">' +
    '<root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';

  await fake.messageHandler({
    type: 'insertDiagramImage',
    slug: 'insert-test',
    xml,
    dataUri: PNG,
    width: 100,
    height: 50,
  });

  const reply = fake.posted.find((m) => m.type === 'diagramImageMerged');
  assert.ok(reply, 'devuelve el diagrama fusionado');
  assert.match(reply.xml, /shape=image/);
  assert.match(reply.xml, /image=data:image\/png,/);
  assert.ok(!reply.xml.includes('image=data:image/png;base64,'), 'estilo compatible con draw.io');
});

test('pegar en un slug que ya no esta abierto no hace nada', async () => {
  captureHtml(question({ titleSlug: 'paste-stale' }));
  fake.posted.length = 0;

  await fake.messageHandler({ type: 'pasteImage', slug: 'otro-problema' });
  assert.deepEqual(fake.posted, []);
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
  fs.rmSync(workspaceDir, { recursive: true, force: true });
  console.log(failures === 0 ? '\nWebview OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
