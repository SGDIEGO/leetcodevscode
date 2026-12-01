// Construccion del catalogo de temas a partir del listado de problemas.
// No depende de VS Code: scripts/gen-tags.mjs y check-api.mjs lo usan tal cual.

import type { TopicTag } from './types';

export interface TagInfo extends TopicTag {
  /** Cuantos problemas del listado tienen este tema. */
  count: number;
}

export interface TagPage {
  total: number;
  questions: { topicTags: TopicTag[] }[];
}

export const TAG_PAGE_SIZE = 100;
export const TAG_CONCURRENCY = 6;

/**
 * LeetCode no expone un endpoint de temas utilizable (Cloudflare bloquea
 * /problems/api/tags/ y la introspeccion GraphQL esta deshabilitada), pero el
 * listado de problemas trae `topicTags`. Recorremos las paginas y agrupamos.
 *
 * `fetchPage` se inyecta para poder probarlo con fetch crudo o con el cliente
 * GraphQL de la extension.
 */
export async function buildTagCatalog(
  fetchPage: (skip: number, limit: number) => Promise<TagPage>,
): Promise<TagInfo[]> {
  const first = await fetchPage(0, TAG_PAGE_SIZE);
  const counts = new Map<string, TagInfo>();

  const add = (page: TagPage): void => {
    for (const question of page.questions) {
      for (const tag of question.topicTags ?? []) {
        const current = counts.get(tag.slug);
        if (current) {
          current.count += 1;
        } else {
          counts.set(tag.slug, { name: tag.name, slug: tag.slug, count: 1 });
        }
      }
    }
  };

  add(first);

  const skips: number[] = [];
  for (let skip = TAG_PAGE_SIZE; skip < first.total; skip += TAG_PAGE_SIZE) {
    skips.push(skip);
  }

  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < skips.length) {
      const skip = skips[next++];
      add(await fetchPage(skip, TAG_PAGE_SIZE));
    }
  };

  const workers = Math.min(TAG_CONCURRENCY, skips.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));

  return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/**
 * LeetCode solo ofrece SQL/Bash para estos temas; la extension es C++.
 * `concurrency` si admite C++, asi que se conserva.
 */
export const NON_CPP_TAGS = new Set(['database', 'shell']);

export function filterCppTags(tags: TagInfo[]): TagInfo[] {
  return tags.filter((tag) => !NON_CPP_TAGS.has(tag.slug));
}
