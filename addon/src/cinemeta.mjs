import { fetchJson } from './lib/http.mjs';
import { createTtlCache } from './lib/cache.mjs';

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io/meta';
const cache = createTtlCache({ ttlMs: 6 * 60 * 60 * 1000, max: 1000 });

/** Достаёт название и год тайтла по imdb-id из Cinemeta (публичный мета-провайдер Stremio). */
export async function getMeta(type, imdbId, { timeoutMs = 8000 } = {}) {
  const cacheKey = `${type}:${imdbId}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const url = `${CINEMETA_BASE}/${encodeURIComponent(type)}/${encodeURIComponent(imdbId)}.json`;
  const payload = await fetchJson(url, { timeoutMs });
  const meta = payload && payload.meta;
  if (!meta || !meta.name) throw new Error(`cinemeta: no meta for ${type}/${imdbId}`);

  const year = Number(String(meta.released || meta.year || '').slice(0, 4)) || 0;
  const result = {
    id: imdbId,
    type,
    name: meta.name,
    originalName: meta.originalName || '',
    year,
    imdbRating: meta.imdbRating || '',
    genres: meta.genres || [],
  };
  cache.set(cacheKey, result);
  return result;
}

export function clearMetaCache() {
  cache.clear();
}
