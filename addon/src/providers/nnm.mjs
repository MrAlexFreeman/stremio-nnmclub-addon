import { fetchBuffer } from '../lib/http.mjs';
import { decodeHtml, stripTags } from '../lib/html.mjs';
import { decodeTorrent, infoHashOf, torrentFiles, torrentName, torrentTrackers } from '../lib/bencode.mjs';
import { createTtlCache } from '../lib/cache.mjs';

const ROW_RE = /<tr class="prow[12]">([\s\S]*?)<\/tr>/g;
const TOPIC_RE = /<a class="genmed topictitle" href="viewtopic\.php\?t=(\d+)">([\s\S]*?)<\/a>/;
const DOWNLOAD_RE = /download\.php\?id=(\d+)/;
const SIZE_RE = /<u>(\d+)<\/u>/;
const SEEDERS_RE = /class="seedmed"><b>(\d+)<\/b>/;
const LEECHERS_RE = /class="leechmed"><b>(\d+)<\/b>/;
const CATEGORY_RE = /<a class="gen"[^>]*>([\s\S]*?)<\/a>/;
const ADDED_RE = /class="gensmall"><u>\d+<\/u>\s*(\d{2}-\d{2}-\d{4})/;

const searchCache = createTtlCache({ ttlMs: 5 * 60 * 1000, max: 300 });
const torrentCache = createTtlCache({ ttlMs: 30 * 60 * 1000, max: 300 });

export function buildSearchUrl(baseUrl, query, start = 0) {
  const url = new URL('/forum/tracker.php', baseUrl);
  url.searchParams.set('nm', query);
  if (start > 0) url.searchParams.set('start', String(start));
  return url.toString();
}

/** Разбирает страницу tracker.php в список раздач. */
export function parseSearchRows(html) {
  const rows = [];
  for (const match of String(html).matchAll(ROW_RE)) {
    const row = match[1];
    const topic = TOPIC_RE.exec(row);
    const download = DOWNLOAD_RE.exec(row);
    if (!topic || !download) continue;

    const size = SIZE_RE.exec(row);
    const seeders = SEEDERS_RE.exec(row);
    const leechers = LEECHERS_RE.exec(row);
    const category = CATEGORY_RE.exec(row);
    const added = ADDED_RE.exec(row);

    rows.push({
      tracker: 'nnm',
      topicId: Number(topic[1]),
      downloadId: Number(download[1]),
      title: stripTags(topic[2]),
      category: category ? stripTags(category[1]) : '',
      sizeBytes: size ? Number(size[1]) : 0,
      seeders: seeders ? Number(seeders[1]) : 0,
      leechers: leechers ? Number(leechers[1]) : 0,
      added: added ? added[1] : '',
    });
  }
  return rows;
}

export function parseTorrent(buf) {
  const { root, infoRange } = decodeTorrent(buf);
  return {
    infoHash: infoHashOf(buf, infoRange),
    name: torrentName(root),
    files: torrentFiles(root),
    trackers: torrentTrackers(root),
    totalBytes: torrentFiles(root).reduce((sum, file) => sum + file.length, 0),
  };
}

export function createNnmProvider(config) {
  const baseUrl = config.nnm.baseUrl;
  const timeoutMs = config.timeoutMs;

  async function searchPage(query, start = 0) {
    const url = buildSearchUrl(baseUrl, query, start);
    const cacheKey = url;
    const cached = searchCache.get(cacheKey);
    if (cached) return cached;

    const response = await fetchBuffer(url, { timeoutMs });
    if (response.status !== 200) throw new Error(`nnm search HTTP ${response.status}`);
    const html = decodeHtml(response.buf, response.headers.get('content-type') || '');
    const rows = parseSearchRows(html);
    searchCache.set(cacheKey, rows);
    return rows;
  }

  async function info(candidate) {
    const cacheKey = `${baseUrl}|${candidate.downloadId}`;
    const cached = torrentCache.get(cacheKey);
    if (cached) return cached;

    const url = `${baseUrl}/forum/download.php?id=${candidate.downloadId}`;
    const response = await fetchBuffer(url, { timeoutMs });
    if (response.status !== 200) throw new Error(`nnm torrent HTTP ${response.status}`);
    const parsed = parseTorrent(response.buf);
    parsed.blob = response.buf;
    torrentCache.set(cacheKey, parsed);
    return parsed;
  }

  return {
    id: 'nnm',
    label: 'NNM-Club',
    enabled: config.nnm.enabled,
    search: searchPage,
    info,
  };
}
