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

function question() {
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
  };
}

async function captureHtml(q = question()) {
  await statement.StatementPanel.show(q);
  return fake.panel.webview.html;
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('la barra tiene seis botones de accion', async () => {
  const html = await captureHtml();
  const actions = [...html.matchAll(/data-action="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(actions, ['open', 'local', 'debug', 'addtest', 'run', 'submit']);
});

test('cada boton es un icono con etiqueta y tooltip', async () => {
  const html = await captureHtml();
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

test('los iconos son SVG en linea con el color del tema', async () => {
  const html = await captureHtml();
  const icons = [...html.matchAll(/<svg viewBox="0 0 24 24"[^>]*stroke="currentColor"/g)];
  assert.equal(icons.length, 6);
  assert.ok(html.includes('data-tip="Añadir test: crea un caso propio'), 'tooltip de Añadir test');
  assert.ok(html.includes('data-tip="Enviar: envía la solución'), 'tooltip de Enviar');
});

test('el panel tiene pestanas de enunciado y diagrama', async () => {
  const html = await captureHtml();
  assert.match(html, /role="tablist"/);
  assert.match(html, /data-tab="statement"/);
  assert.match(html, /data-tab="diagram"/);
  assert.match(html, /id="statement-view"/);
  assert.match(html, /id="diagram-view"/);
});

test('el diagrama usa el iframe oficial de draw.io', async () => {
  const html = await captureHtml();
  assert.match(html, /frame-src https:\/\/embed\.diagrams\.net/);
  assert.ok(html.includes('https://embed.diagrams.net/?embed=1&proto=json'));
  assert.ok(html.includes('useInternalClipboard: true'), 'portapapeles interno');
  assert.ok(html.includes('suppressNewWindows: true'), 'sin ventanas emergentes');
  assert.ok(html.includes("action: 'load'"), 'accion load');
  assert.ok(html.includes('autosave: 1'), 'autoguardado');
});

test('el script del panel es JavaScript valido', async () => {
  const html = await captureHtml();
  const match = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, 'falta el script del panel');
  assert.doesNotThrow(() => new Function(match[1]));
});

test('un </script> dentro del diagrama no cierra la etiqueta', async () => {
  const dir = path.join(workspaceDir, 'leetcode', '9999-xss-test');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'diagram.drawio'),
    '<mxfile host="app.diagrams.net"><diagram id="p" name="Page-1"><mxGraphModel><root>' +
      '<mxCell id="0"/><mxCell id="1" parent="0"/>' +
      '<mxCell id="2" value="</script><img src=x onerror=alert(1)>" vertex="1" parent="1"/>' +
      '</root></mxGraphModel></diagram></mxfile>',
    'utf8',
  );

  const html = await captureHtml({
    ...question(),
    questionId: '9999',
    questionFrontendId: '9999',
    title: 'XSS',
    titleSlug: 'xss-test',
  });

  assert.equal((html.match(/<\/script>/g) ?? []).length, 1);
  assert.ok(html.includes('\\u003c/script>'));
  assert.ok(!html.includes('</script><img'));
});

test('las acciones siguen llegando a los comandos', async () => {
  fake.commands.length = 0;
  await captureHtml();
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
    await fake.messageHandler({ type, slug: 'ugly-number-iii' });
    assert.deepEqual(fake.commands.at(-1), { command, slug: 'ugly-number-iii' });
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
  fs.rmSync(workspaceDir, { recursive: true, force: true });
  console.log(failures === 0 ? '\nWebview OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
