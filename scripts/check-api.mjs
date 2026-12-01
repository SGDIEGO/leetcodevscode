// Verifica el contrato de las queries contra la API real, sin sesion.
// Usa exactamente las mismas queries y variables que la extension.
//
//   npx tsc && node scripts/check-api.mjs
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PROBLEM_LIST_QUERY, QUESTION_QUERY, USER_STATUS_QUERY, DAILY_QUERY, listProblemsVariables } =
  require('../out/api/queries.js');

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
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    throw new Error(`HTML en lugar de JSON (HTTP ${res.status})`);
  }
  const payload = JSON.parse(text);
  if (payload.errors) {
    throw new Error(payload.errors.map((e) => e.message).join('; '));
  }
  return payload.data;
}

const checks = [];
function check(name, fn) {
  checks.push({ name, fn });
}

check('listado sin busqueda (filters debe ser {})', async () => {
  const data = await gql(PROBLEM_LIST_QUERY, listProblemsVariables(0, 3));
  if (!(data.problemsetQuestionList.total > 1000)) {
    throw new Error(`total inesperado: ${data.problemsetQuestionList.total}`);
  }
  return `${data.problemsetQuestionList.total} problemas`;
});

check('listado con busqueda', async () => {
  const data = await gql(PROBLEM_LIST_QUERY, listProblemsVariables(0, 3, 'binary tree'));
  if (data.problemsetQuestionList.questions.length === 0) {
    throw new Error('sin resultados');
  }
  return `${data.problemsetQuestionList.total} coincidencias`;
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
