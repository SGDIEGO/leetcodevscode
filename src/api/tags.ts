import type { JsonStore } from '../cache/store';
import { listProblemTags } from './graphql';
import { buildTagCatalog, filterCppTags, type TagInfo } from './tag-catalog';
import { TOPIC_TAG_SNAPSHOT } from './tag-snapshot';

const CACHE_KEY = 'topic-tags-v1';
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;

let store: JsonStore | undefined;
let logger: ((line: string) => void) | undefined;
let refreshing: Promise<TagInfo[]> | undefined;

export function initTagCatalog(storage: JsonStore, log?: (line: string) => void): void {
  store = storage;
  logger = log;
}

/**
 * Devuelve el catalogo al instante: cache fresca, cache vieja o snapshot
 * empaquetado. Si hace falta, lanza un refresco en segundo plano que estara
 * disponible la proxima vez.
 */
export async function getTopicTags(): Promise<TagInfo[]> {
  const fresh = await store?.read<TagInfo[]>(CACHE_KEY, CACHE_TTL);
  if (fresh?.length) {
    return filterCppTags(fresh);
  }

  const stale = await store?.read<TagInfo[]>(CACHE_KEY);
  void refreshTopicTags().catch(() => {
    // el snapshot sigue siendo util; el error se registra en el refresco
  });

  return filterCppTags(stale?.length ? stale : TOPIC_TAG_SNAPSHOT);
}

/** Recorre el listado completo y persiste el catalogo actualizado. */
export async function refreshTopicTags(): Promise<TagInfo[]> {
  if (refreshing) {
    return refreshing;
  }

  refreshing = (async () => {
    const catalog = filterCppTags(
      await buildTagCatalog((skip, limit) => listProblemTags(skip, limit)),
    );
    await store?.write(CACHE_KEY, catalog);
    logger?.(`[temas] catalogo actualizado: ${catalog.length} temas`);
    return catalog;
  })();

  try {
    return await refreshing;
  } catch (error) {
    logger?.(
      `[temas] no pude actualizar el catalogo: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw error;
  } finally {
    refreshing = undefined;
  }
}
