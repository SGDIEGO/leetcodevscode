// Pruebas del panel del enunciado con `vscode` simulado.
// Ejecuta sobre out/:  npx tsc && node scripts/test-webview.cjs
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const fake = {
  panel: undefined,
  messageHandler: undefined,
  commands: [],
};

const vscodeStub = {
  ViewColumn: { Beside: -2 },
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
  },
  commands: {
    executeCommand: async (command, slug) => {
      fake.commands.push({ command, slug });
    },
  },
};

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

function captureHtml() {
  statement.StatementPanel.show(question());
  return fake.panel.webview.html;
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
  assert.equal(icons.length, 6);
  assert.ok(html.includes('data-tip="Añadir test: crea un caso propio'), 'tooltip de Añadir test');
  assert.ok(html.includes('data-tip="Enviar: envía la solución'), 'tooltip de Enviar');
});

test('las acciones siguen llegando a los comandos', async () => {
  fake.commands.length = 0;
  captureHtml();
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
  console.log(failures === 0 ? '\nWebview OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
