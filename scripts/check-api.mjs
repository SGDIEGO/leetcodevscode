// Verifica el contrato de las queries contra la API real, sin sesion.
// Usa exactamente las mismas queries y variables que la extension.
//
//   npx tsc && node scripts/check-api.mjs
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  PROBLEM_LIST_QUERY,
  PROBLEM_TAGS_QUERY,
  QUESTION_QUERY,
  USER_STATUS_QUERY,
  DAILY_QUERY,
  listProblemsVariables,
} = require('../out/api/queries.js');
const { buildTagCatalog, filterCppTags } = require('../out/api/tag-catalog.js');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function gql(query, variables = {}) {
  const res = await fetch('https://leetcode.com/graphql/', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': UA,
      origin: 'https://leetcode.com',
      referer: 'https://leetcode.com/problemset/all/',
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    throw new Error(`HTML en lugar de JSON (HTTP ${res.status})`);
  }
  const payload = JSON.parse(text);
  if (payload.errors) {
    throw new Error(payload.errors.map((error) => error.message).join('; '));
  }
  return payload.data;
}

async function list(filters) {
  const data = await gql(PROBLEM_LIST_QUERY, listProblemsVariables(0, 5, filters));
  return data.problemsetQuestionList;
}

const checks = [];
function check(name, fn) {
  checks.push({ name, fn });
}

check('listado sin filtros (filters debe ser {})', async () => {
  const page = await list({});
  if (!(page.total > 1000)) {
    throw new Error(`total inesperado: ${page.total}`);
  }
  return `${page.total} problemas`;
});

check('filtro por dificultad', async () => {
  const page = await list({ difficulty: 'EASY' });
  const bad = page.questions.find((question) => question.difficulty !== 'Easy');
  if (bad) {
    throw new Error(`resultado inesperado: ${bad.title} (${bad.difficulty})`);
  }
  return `${page.total} faciles`;
});

check('filtro por temas (AND)', async () => {
  const page = await list({ tags: ['math', 'binary-search'] });
  for (const question of page.questions) {
    const slugs = question.topicTags.map((tag) => tag.slug);
    if (!slugs.includes('math') || !slugs.includes('binary-search')) {
      throw new Error(`${question.title} no tiene ambos temas: ${slugs.join(', ')}`);
    }
  }
  return `${page.total} con math + binary-search`;
});

check('dificultad + temas', async () => {
  const page = await list({ difficulty: 'MEDIUM', tags: ['dynamic-programming'] });
  for (const question of page.questions) {
    const slugs = question.topicTags.map((tag) => tag.slug);
    if (question.difficulty !== 'Medium' || !slugs.includes('dynamic-programming')) {
      throw new Error(`resultado inesperado: ${question.title}`);
    }
  }
  return `${page.total} medium con DP`;
});

check('busqueda + dificultad + temas', async () => {
  const page = await list({
    search: 'tree',
    difficulty: 'MEDIUM',
    tags: ['binary-tree'],
  });
  for (const question of page.questions) {
    const slugs = question.topicTags.map((tag) => tag.slug);
    if (question.difficulty !== 'Medium' || !slugs.includes('binary-tree')) {
      throw new Error(`resultado inesperado: ${question.title}`);
    }
  }
  if (page.questions.length === 0) {
    throw new Error('sin resultados');
  }
  return `${page.total} coincidencias`;
});

check('enunciado (two-sum)', async () => {
  const data = await gql(QUESTION_QUERY, { titleSlug: 'two-sum' });
  const question = data.question;
  if (!question?.metaData || question.exampleTestcaseList.length === 0) {
    throw new Error('faltan metadatos o ejemplos');
  }
  const meta = JSON.parse(question.metaData);
  if (!meta.name || !meta.params) {
    throw new Error('metaData sin nombre o parametros');
  }
  return `${question.title} · ${meta.params.length} params · ${question.exampleTestcaseList.length} ejemplos`;
});

check('ID visible vs interno', async () => {
  const data = await gql(QUESTION_QUERY, { titleSlug: 'ugly-number-iii' });
  const question = data.question;
  if (!question) {
    throw new Error('sin pregunta');
  }
  if (question.questionFrontendId !== '1201') {
    throw new Error(`frontend inesperado: ${question.questionFrontendId}`);
  }
  if (question.questionId !== '1307') {
    throw new Error(`interno inesperado: ${question.questionId}`);
  }
  // El juez necesita el interno; si esta comprobacion falla, los envios usan
  // el numero equivocado.
  return `muestra ${question.questionFrontendId}, envia ${question.questionId}`;
});

check('userStatus anonimo', async () => {
  const data = await gql(USER_STATUS_QUERY);
  if (typeof data.userStatus.isSignedIn !== 'boolean') {
    throw new Error('respuesta inesperada');
  }
  return `isSignedIn=${data.userStatus.isSignedIn}`;
});

check('reto diario', async () => {
  const data = await gql(DAILY_QUERY);
  const daily = data.activeDailyCodingChallengeQuestion;
  if (!daily?.question?.titleSlug) {
    throw new Error('sin pregunta');
  }
  return `${daily.date} · ${daily.question.title}`;
});

check('catalogo de temas', async () => {
  const catalog = filterCppTags(
    await buildTagCatalog(async (skip, limit) => {
      const data = await gql(PROBLEM_TAGS_QUERY, { skip, limit });
      return data.problemsetQuestionList;
    }),
  );
  const slugs = new Set(catalog.map((tag) => tag.slug));
  if (catalog.length < 150) {
    throw new Error(`solo ${catalog.length} temas`);
  }
  for (const slug of ['math', 'binary-search', 'dynamic-programming']) {
    if (!slugs.has(slug)) {
      throw new Error(`falta el tema ${slug}`);
    }
  }
  for (const slug of ['database', 'shell']) {
    if (slugs.has(slug)) {
      throw new Error(`no deberia incluir ${slug} (no admite C++)`);
    }
  }
  return `${catalog.length} temas C++`;
});

let failures = 0;
for (const { name, fn } of checks) {
  try {
    const detail = await fn();
    console.log(`OK    ${name}  (${detail})`);
  } catch (error) {
    failures++;
    console.log(`FALLO ${name}  ->  ${error.message}`);
  }
}

console.log(failures === 0 ? '\nContrato OK' : `\n${failures} fallo(s)`);
process.exit(failures === 0 ? 0 : 1);
