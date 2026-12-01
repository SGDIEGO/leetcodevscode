// Pruebas del selector de filtros con `vscode` simulado.
// Ejecuta sobre out/:  npx tsc && node scripts/test-filters.cjs
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

// --- stub de vscode -------------------------------------------------------
const fake = {
  pickers: [],
  lastShowQuickPick: undefined,
  nextDifficulty: undefined,
  warnings: [],
};

function tick() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function until(check, label) {
  for (let i = 0; i < 50; i++) {
    if (check()) {
      return;
    }
    await tick();
  }
  throw new Error(`timeout esperando ${label}`);
}

class QuickPick {
  constructor() {
    this.acceptHandlers = [];
    this.hideHandlers = [];
    this.items = [];
    this.selectedItems = [];
    this.activeItems = [];
    this.disposed = false;
    this.visible = false;
    this.canSelectMany = false;
  }
  show() {
    this.visible = true;
    if (this.activeItems.length === 0 && this.items.length > 0) {
      this.activeItems = [this.items[0]];
    }
    fake.pickers.push(this);
  }
  hide() {
    this.visible = false;
  }
  dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.visible = false;
    for (const handler of this.hideHandlers) {
      handler();
    }
  }
  onDidAccept(handler) {
    this.acceptHandlers.push(handler);
    return { dispose: () => {} };
  }
  onDidHide(handler) {
    this.hideHandlers.push(handler);
    return { dispose: () => {} };
  }
  accept() {
    for (const handler of this.acceptHandlers) {
      handler();
    }
  }
  escape() {
    for (const handler of this.hideHandlers) {
      handler();
    }
  }
}

const vscodeStub = {
  ThemeIcon: class {
    constructor(id) {
      this.id = id;
    }
  },
  ThemeColor: class {
    constructor(id) {
      this.id = id;
    }
  },
  ProgressLocation: { Window: 10 },
  window: {
    createQuickPick: () => new QuickPick(),
    showQuickPick: async (items, options) => {
      fake.lastShowQuickPick = { items, options };
      return fake.nextDifficulty;
    },
    withProgress: async (_options, task) => task(),
    showWarningMessage: async (message) => {
      fake.warnings.push(message);
    },
  },
};

const catalog = [
  { name: 'Array', slug: 'array', count: 5 },
  { name: 'Dynamic Programming', slug: 'dynamic-programming', count: 4 },
  { name: 'Math', slug: 'math', count: 3 },
];

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return vscodeStub;
  if (request.endsWith('api/tags')) return { getTopicTags: async () => catalog };
  return originalLoad.call(this, request, parent, isMain);
};

const picker = require(path.join(__dirname, '..', 'out', 'problems', 'filterPicker.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function reset() {
  fake.pickers.length = 0;
  fake.lastShowQuickPick = undefined;
  fake.nextDifficulty = undefined;
  fake.warnings.length = 0;
}

test('temas: escribir y pulsar Enter sin marcar usa la fila resaltada', async () => {
  const pending = picker.pickTags([]);
  await until(() => fake.pickers.length === 1, 'selector de temas');
  const tags = fake.pickers[0];

  assert.equal(tags.canSelectMany, true);
  tags.activeItems = [tags.items[1]];
  tags.accept();

  assert.deepEqual(await pending, ['dynamic-programming']);
});

test('temas: si hay marcas, Enter devuelve las marcadas', async () => {
  const pending = picker.pickTags(['math']);
  await until(() => fake.pickers.length === 1, 'selector de temas');
  const tags = fake.pickers[0];
  assert.deepEqual(
    tags.selectedItems.map((item) => item.slug),
    ['math'],
    'abre con los temas actuales marcados',
  );

  tags.selectedItems = [tags.items[0], tags.items[2]];
  tags.activeItems = [tags.items[1]];
  tags.accept();

  assert.deepEqual(await pending, ['array', 'math']);
});

test('temas: Escape no cambia nada', async () => {
  const pending = picker.pickTags([]);
  await until(() => fake.pickers.length === 1, 'selector de temas');
  fake.pickers[0].escape();
  assert.equal(await pending, undefined);
});

test('el menu de filtros se cierra antes de abrir el selector de temas', async () => {
  const pending = picker.pickFilterState({ tags: ['math'] });
  await until(() => fake.pickers.length === 1, 'menu de filtros');
  const menu = fake.pickers[0];
  assert.equal(menu.title, 'Filtros de problemas');
  assert.match(menu.items[1].label, /1 seleccionados/);

  menu.selectedItems = [menu.items[1]];
  menu.accept();
  await until(() => fake.pickers.length === 2, 'selector de temas');

  assert.equal(menu.disposed, true, 'el menu debe liberarse antes del siguiente picker');
  const tags = fake.pickers[1];
  assert.equal(tags.canSelectMany, true);
  tags.selectedItems = [tags.items[0], tags.items[2]];
  tags.accept();

  assert.deepEqual(await pending, { tags: ['array', 'math'] });
});

test('dificultad: el menu aplica la elegida', async () => {
  const pending = picker.pickFilterState({ tags: ['math'] });
  await until(() => fake.pickers.length === 1, 'menu de filtros');
  const menu = fake.pickers[0];
  fake.nextDifficulty = { label: 'Difícil', value: 'HARD' };
  menu.selectedItems = [menu.items[0]];
  menu.accept();

  assert.deepEqual(await pending, { tags: ['math'], difficulty: 'HARD' });
});

test('limpiar borra dificultad y temas', async () => {
  const pending = picker.pickFilterState({ difficulty: 'EASY', tags: ['math'] });
  await until(() => fake.pickers.length === 1, 'menu de filtros');
  const menu = fake.pickers[0];
  assert.ok(
    menu.items.some((item) => item.action === 'clear'),
    'con filtros activos debe ofrecer limpiar',
  );
  menu.selectedItems = [menu.items.find((item) => item.action === 'clear')];
  menu.accept();
  assert.deepEqual(await pending, {});
});

test('cerrar el menu no toca los filtros', async () => {
  const pending = picker.pickFilterState({ difficulty: 'HARD' });
  await until(() => fake.pickers.length === 1, 'menu de filtros');
  fake.pickers[0].escape();
  assert.equal(await pending, undefined);
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    reset();
    try {
      await fn();
      console.log(`OK    ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`FALLO ${name}\n      ${error.message}`);
    }
  }
  console.log(failures === 0 ? '\nFiltros OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
