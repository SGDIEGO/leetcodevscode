// Pruebas del arbol de problemas con `vscode` y el cliente GraphQL simulados.
// Se ejecuta sobre out/ (npx tsc && node scripts/test-provider.cjs).
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

// --- stub de vscode -------------------------------------------------------
class EventEmitter {
  constructor() {
    this.listeners = [];
    this.event = (listener) => {
      this.listeners.push(listener);
      return { dispose: () => {} };
    };
  }
  fire(value) {
    for (const listener of this.listeners) listener(value);
  }
}

class TreeItem {
  constructor(label, collapsibleState) {
    this.label = label;
    this.collapsibleState = collapsibleState;
  }
}

const vscodeStub = {
  EventEmitter,
  TreeItem,
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon: class {
    constructor(id, color) {
      this.id = id;
      this.color = color;
    }
  },
  ThemeColor: class {
    constructor(id) {
      this.id = id;
    }
  },
  MarkdownString: class {
    constructor(value) {
      this.value = value;
    }
  },
  workspace: {
    getConfiguration: () => ({ get: (_key, fallback) => fallback }),
  },
};

// --- stub de la API -------------------------------------------------------
const api = {
  total: 0,
  calls: [],
  /** Cada llamada devuelve una promesa que el test resuelve a mano. */
  pending: [],
  enqueue(total) {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.pending.push({ promise, resolve, reject });
    this.total = total;
    return promise;
  },
};

function problem(id) {
  return {
    frontendQuestionId: String(id),
    title: `Problema ${id}`,
    titleSlug: `problema-${id}`,
    difficulty: 'Easy',
    acRate: 50,
    isPaidOnly: false,
    topicTags: [],
  };
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'vscode') return vscodeStub;
  if (request.endsWith('api/graphql')) {
    return {
      listProblems: (skip, limit, filters) => {
        api.calls.push({ skip, limit, filters: JSON.parse(JSON.stringify(filters)) });
        return api.enqueue(api.total);
      },
      getDailyChallenge: async () => ({ question: { titleSlug: 'x' } }),
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { ProblemProvider } = require(path.join(__dirname, '..', 'out', 'problems', 'provider.js'));

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Sin esto, un test colgado se traduce en una salida silenciosa con codigo 0. */
function withTimeout(promise, ms = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout de ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Resuelve la ultima peticion pendiente con `count` problemas. */
async function respond(count, total) {
  const call = api.pending.shift();
  assert.ok(call, 'no hay peticion pendiente');
  call.resolve({ total, questions: Array.from({ length: count }, (_, i) => problem(i + 1)) });
  await tick();
}

function labels(provider) {
  return provider.getChildren().map((node) => provider.getTreeItem(node).label);
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('carga inicial, nodo "cargar mas" y filtros en la peticion', async () => {
  const provider = new ProblemProvider({ difficulty: 'HARD', tags: ['math'] });
  const loading = provider.loadMore();
  await respond(3, 10);
  await loading;

  assert.equal(api.calls.length, 1);
  assert.deepEqual(api.calls[0].filters, { difficulty: 'HARD', tags: ['math'] });
  const items = labels(provider);
  assert.deepEqual(items, [
    'Reto diario',
    'Buscar problema...',
    '1. Problema 1',
    '2. Problema 2',
    '3. Problema 3',
    'Cargar mas...',
  ]);
});

test('la fila de buscar muestra el estado y abre los filtros', async () => {
  const withFilters = new ProblemProvider({ difficulty: 'HARD', tags: ['math'] });
  const search = withFilters.getTreeItem({ kind: 'search' });
  assert.equal(search.description, 'Difícil · 1 tema');
  assert.equal(search.contextValue, 'leetcode.search.active');

  const clean = new ProblemProvider();
  const plain = clean.getTreeItem({ kind: 'search' });
  assert.equal(plain.description, undefined, 'sin filtros no añade ruido');
  assert.equal(plain.contextValue, 'leetcode.search');
});

test('cambiar filtros a mitad de carga descarta la respuesta vieja', async () => {
  const provider = new ProblemProvider();
  provider.loadMore();
  await tick();

  provider.setFilters({ difficulty: 'EASY' });
  assert.equal(api.calls.length, 2, 'debe lanzar una peticion nueva sin esperar');
  assert.deepEqual(api.calls[1].filters, { difficulty: 'EASY' });

  const [stale, fresh] = api.pending;

  // Llega primero la respuesta vieja (sin filtros): se ignora.
  stale.resolve({ total: 99, questions: [problem(999)] });
  await tick();
  assert.deepEqual(
    provider.getChildren().filter((node) => node.kind === 'problem'),
    [],
    'la respuesta obsoleta no debe pintarse',
  );

  // Ahora la respuesta nueva.
  fresh.resolve({ total: 2, questions: [problem(1), problem(2)] });
  await tick();

  const problems = provider
    .getChildren()
    .filter((node) => node.kind === 'problem')
    .map((node) => node.problem.titleSlug);
  assert.deepEqual(problems, ['problema-1', 'problema-2']);
});

test('sin resultados muestra el nodo de estado vacio', async () => {
  const provider = new ProblemProvider({ tags: ['geometry'] });
  const loading = provider.loadMore();
  await respond(0, 0);
  await loading;

  const items = labels(provider);
  assert.ok(items.includes('Sin problemas con estos filtros'));
  assert.ok(!items.includes('Cargar mas...'));
});

test('error de red muestra el nodo de reintento', async () => {
  const provider = new ProblemProvider();
  const loading = provider.loadMore();
  api.pending.shift().reject(new Error('403 de Cloudflare'));
  await loading;

  const nodes = provider.getChildren();
  const error = nodes.find((node) => node.kind === 'error');
  assert.ok(error, 'debe haber un nodo de error');
  assert.equal(provider.getTreeItem(error).tooltip ?? undefined, '403 de Cloudflare');
  assert.ok(labels(provider).includes('No se pudo cargar'));
});

test('reset libera el flag de carga aunque haya una peticion en vuelo', async () => {
  const provider = new ProblemProvider();
  provider.loadMore();
  await tick();

  provider.reset();
  const loading = provider.loadMore();
  await tick();
  assert.equal(api.calls.length, 2, 'reset debe permitir lanzar otra carga');

  // Llega primero la obsoleta: se descarta y no debe romper la carga nueva.
  api.pending[0].resolve({ total: 50, questions: [problem(50)] });
  await tick();
  // La nueva responde despues y es la que se pinta.
  api.pending[1].resolve({ total: 1, questions: [problem(1)] });
  await loading;

  assert.deepEqual(
    provider
      .getChildren()
      .filter((node) => node.kind === 'problem')
      .map((node) => node.problem.titleSlug),
    ['problema-1'],
  );
});

test('setFilters con los mismos filtros no recarga', async () => {
  const provider = new ProblemProvider({ difficulty: 'EASY' });
  const loading = provider.loadMore();
  await respond(1, 1);
  await loading;

  provider.setFilters({ difficulty: 'EASY', tags: [] });
  assert.equal(api.calls.length, 1, 'no deberia lanzar otra peticion');
});

(async () => {
  let failures = 0;
  for (const { name, fn } of tests) {
    try {
      await withTimeout(fn());
      console.log(`OK    ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`FALLO ${name}\n      ${error.message}`);
    } finally {
      api.calls.length = 0;
      api.pending.length = 0;
      api.total = 0;
    }
  }
  console.log(failures === 0 ? '\nArbol OK' : `\n${failures} fallo(s)`);
  process.exit(failures === 0 ? 0 : 1);
})();
