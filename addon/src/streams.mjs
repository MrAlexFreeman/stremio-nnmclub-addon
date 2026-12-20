import { getMeta } from './cinemeta.mjs';
import { shortQualityLabel, parseQuality } from './lib/quality.mjs';
import {
  findEpisodeIndex,
  isCollectionTitle,
  isSampleFile,
  isVideoFile,
  largestVideoIndex,
  seasonNumberInTitle,
  seasonRangeInTitle,
  titleScore,
  yearScore,
} from './lib/match.mjs';
import { mapLimit } from './lib/limit.mjs';

const MIN_VIDEO_BYTES = 30 * 1024 * 1024;
const TITLE_THRESHOLD = 0.55;
const YEAR_THRESHOLD = 0.7;

const ENGINE_URL = (process.env.STREMIO_ENGINE || 'http://127.0.0.1:11470').replace(/\/+$/, '');
const PREWARM_LIMIT = Number(process.env.PREWARM_LIMIT || 5);

/**
 * Заранее отдаёт торрент-движку Stremio сам .torrent (POST /create {blob}).
 *
 * Зачем: если движку дать только infoHash, он вынужден тянуть метаданные
 * (ut_metadata) у пиров — на живом сваpме это десятки секунд до старта.
 * С готовым .torrent движок поднимается мгновенно, сразу с трекерами раздачи,
 * и метаданные остаются в кеше на диске. К моменту клика по серии всё готово.
 */
export function createPrewarmer({ engineUrl = ENGINE_URL, limit = PREWARM_LIMIT } = {}) {
  let used = 0;
  return function prewarm(torrent) {
    if (used >= limit || !torrent || !torrent.blob) return false;
    used += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    fetch(`${engineUrl}/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ blob: torrent.blob.toString('hex') }),
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return true;
  };
}

export function parseStremioId(id) {
  const parts = String(id || '').split(':');
  return {
    imdbId: parts[0] || '',
    season: parts[1] ? Number(parts[1]) : null,
    episode: parts[2] ? Number(parts[2]) : null,
  };
}

export function buildQueries(meta, season) {
  const name = meta.name;
  const year = meta.year || '';
  const queries = [];
  if (!season) {
    queries.push(year ? `${name} ${year}` : name);
  } else {
    const padded = String(season).padStart(2, '0');
    queries.push(`${name} S${padded}`, `${name} сезон ${season}`);
    if (year) queries.push(`${name} ${year}`);
  }
  if (meta.originalName && meta.originalName !== name) {
    queries.push(year ? `${meta.originalName} ${year}` : meta.originalName);
  }
  return [...new Set(queries)];
}

function nameMatchScore(candidate, meta) {
  const own = titleScore(meta.name, candidate.title);
  const original = meta.originalName ? titleScore(meta.originalName, candidate.title) : 0;
  return Math.max(own, original);
}

function seasonMatches(candidate, season) {
  const found = seasonNumberInTitle(candidate.title);
  if (found !== null && found !== season) return false;
  const range = seasonRangeInTitle(candidate.title);
  return !range || (range.from <= season && season <= range.to);
}

/** Скор кандидата: насколько заголовок похож на тайтл и совпадает ли год/сезон. */
export function scoreCandidate(candidate, meta, { season } = {}) {
  if (!season && isCollectionTitle(candidate.title)) return 0;
  if (season && !seasonMatches(candidate, season)) return 0;

  const nameScore = nameMatchScore(candidate, meta);
  // Для сериалов год не проверяем: сезон уже отсекает чужие тайтлы.
  const yScore = season ? 1 : yearScore(meta.year, candidate.title);
  if (nameScore < TITLE_THRESHOLD || yScore < YEAR_THRESHOLD) return 0;

  const base = nameScore * 0.7 + yScore * 0.3;
  const seasonPenalty = season && seasonRangeInTitle(candidate.title) ? 0.8 : 1;
  const seederBonus = Math.min(candidate.seeders || 0, 100) / 1000;
  return base * seasonPenalty + seederBonus;
}

function pickFileIndex(torrent, { season, episode }) {
  const files = torrent.files || [];
  const videoFiles = files.filter((file) => isVideoFile(file.path) && !isSampleFile(file.path));
  if (!videoFiles.length) return -1;

  if (season) {
    const episodeIndex = findEpisodeIndex(files, { season, episode });
    if (episodeIndex >= 0) return episodeIndex;
    if (videoFiles.length === 1) return files.indexOf(videoFiles[0]);
    return -1;
  }
  const largest = largestVideoIndex(files);
  return largest >= 0 ? largest : videoFiles.map((file) => files.indexOf(file))[0];
}

function humanBytes(bytes) {
  if (!bytes) return '';
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

function buildStream(candidate, torrent, fileIdx) {
  const file = torrent.files[fileIdx] || { path: [], length: 0 };
  const quality = parseQuality(candidate.title);
  const label = shortQualityLabel(quality) || 'торрент';
  const seeders = candidate.seeders ? ` • ${candidate.seeders} сидов` : '';
  const filename = file.path.join('/') || torrent.name;

  const sources = [`dht:${torrent.infoHash}`];
  for (const tracker of torrent.trackers) sources.push(`tracker:${tracker}`);

  return {
    name: `${candidate.trackerLabel} ${label}`.trim(),
    title: `${candidate.title}\n${humanBytes(file.length || torrent.totalBytes)}${seeders}`,
    infoHash: torrent.infoHash,
    fileIdx: Math.max(fileIdx, 0),
    sources,
    behaviorHints: {
      bingeGroup: `${candidate.providerId}-${quality.resolution || 'sd'}`,
      filename,
      videoSize: file.length || torrent.totalBytes || undefined,
    },
  };
}

/**
 * Ищет раздачи у одного провайдера и обогащает их данными торрента.
 * Возвращает готовые элементы `streams` для Stremio.
 */
export async function collectProviderStreams(provider, queries, meta, options = {}) {
  const { season = null, episode = null, maxCandidates = 10, concurrency = 4, prewarm = null } = options;
  const found = new Map();

  for (const query of queries) {
    let rows = [];
    try {
      rows = await provider.search(query);
    } catch {
      continue;
    }
    for (const row of rows) {
      const key = `${row.tracker}:${row.topicId || row.downloadId}`;
      if (found.has(key)) continue;
      const score = scoreCandidate(row, meta, { season });
      if (score <= 0) continue;
      found.set(key, { ...row, score });
    }
    if (found.size >= maxCandidates * 3) break;
  }

  const ranked = [...found.values()].sort((a, b) => b.score - a.score || b.seeders - a.seeders).slice(0, maxCandidates);

  const enriched = await mapLimit(ranked, concurrency, async (candidate) => {
    const torrent = await provider.info(candidate);
    const fileIdx = pickFileIndex(torrent, { season, episode });
    if (fileIdx < 0) return null;
    const file = torrent.files[fileIdx];
    if (file && file.length < MIN_VIDEO_BYTES) return null;
    if (prewarm) prewarm(torrent);
    return buildStream(
      {
        ...candidate,
        providerId: provider.id,
        trackerLabel: provider.label,
      },
      torrent,
      fileIdx,
    );
  });

  return enriched.filter(Boolean);
}

function dedupe(streams) {
  const seen = new Set();
  const result = [];
  for (const stream of streams) {
    const key = `${stream.infoHash}:${stream.fileIdx}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(stream);
  }
  return result;
}

/** Полный ответ Stremio: meta → запросы → провайдеры → дедупликация. */
export async function buildStreams({ type, id }, { providers = [], maxResults = 12 } = {}) {
  const { imdbId, season, episode } = parseStremioId(id);
  if (!/^tt\d+$/.test(imdbId)) return { streams: [] };

  let meta;
  try {
    meta = await getMeta(type, imdbId);
  } catch {
    return { streams: [] };
  }

  const queries = buildQueries(meta, season);
  const prewarm = createPrewarmer();
  const batches = await Promise.all(
    providers
      .filter((provider) => provider.enabled)
      .map((provider) =>
        collectProviderStreams(provider, queries, meta, {
          season,
          episode,
          maxCandidates: Math.max(6, Math.ceil(maxResults / 2)),
          prewarm,
        }).catch(() => []),
      ),
  );

  const streams = dedupe(batches.flat()).slice(0, maxResults);
  // Stremio's addon response parser rejects an object carrying two exclusive
  // response keys at once: `streams` + `meta` makes the whole answer invalid.
  return { streams };
}
