// Regenera src/api/tag-snapshot.ts con el catalogo de temas actual de LeetCode.
//
//   npx tsc && node scripts/gen-tags.mjs
//
// El snapshot hace que el selector de temas funcione sin red y sin esperar a
// las ~42 peticiones que cuesta recorrer el listado completo.
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { buildTagCatalog, filterCppTags } = require('../out/api/tag-catalog.js');
const { PROBLEM_TAGS_QUERY } = require('../out/api/queries.js');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function gql(query, variables) {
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

async function main() {
  const catalog = filterCppTags(
    await buildTagCatalog(async (skip, limit) => {
      const data = await gql(PROBLEM_TAGS_QUERY, { skip, limit });
      return data.problemsetQuestionList;
    }),
  );

  const date = new Date().toISOString().slice(0, 10);
  const content = `// Generado por scripts/gen-tags.mjs (${date}). No editar a mano.
// Snapshot de los temas de LeetCode para que el selector funcione sin red.
import type { TagInfo } from './tag-catalog';

export const TOPIC_TAG_SNAPSHOT: TagInfo[] = ${JSON.stringify(catalog, null, 2)};
`;

  await writeFile(new URL('../src/api/tag-snapshot.ts', import.meta.url), content, 'utf8');
  console.log(`src/api/tag-snapshot.ts: ${catalog.length} temas`);
}

main().catch((error) => {
  console.error('FALLO:', error instanceof Error ? error.message : error);
  process.exit(1);
});
