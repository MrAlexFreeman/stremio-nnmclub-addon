import { fetchBuffer } from '../lib/http.mjs';
import { decodeHtml, stripTags } from '../lib/html.mjs';
import { decodeTorrent, infoHashOf, torrentFiles, torrentName, torrentTrackers } from '../lib/bencode.mjs';
import { createTtlCache } from '../lib/cache.mjs';
import { readCookieFile } from '../config.mjs';

const ROW_RE = /<tr[^>]*id="trs-tr-(\d+)"[^>]*>([\s\S]*?)<\/tr>/g;
const TITLE_RE = /<a[^>]*class="[^"]*(?:tLink|tt-text)[^"]*"[^>]*href="viewtopic\.php\?t=\d+"[^>]*>([\s\S]*?)<\/a>/;
const FALLBACK_TITLE_RE = /<a[^>]*href="viewtopic\.php\?t=\d+"[^>]*class="[^"]*(?:tLink|bold)[^"]*"[^>]*>([\s\S]*?)<\/a>/;
const SIZE_RE = /class="[^"]*tor-size[^"]*"[^>]*data-ts_text="(\d+)"/;
const SIZE_FALLBACK_RE = /<td[^>]*class="[^"]*tor-size[^"]*"[^>]*>([\s\S]*?)<\/td>/;
const SEEDERS_RE = /class="[^"]*seedmed[^"]*"[^>]*data-ts_text="(\d+)"/;
const SEEDERS_FALLBACK_RE = /class="[^"]*seedmed[^"]*"[^>]*>\s*(?:<b>)?\s*(\d+)/;
const LEECHERS_RE = /class="[^"]*leechmed[^"]*"[^>]*data-ts_text="(\d+)"/;
const CF_CHALLENGE_RE = /just a moment|cf-chl|challenge-platform|cf-mitigated/i;

const searchCache = createTtlCache({ ttlMs: 5 * 60 * 1000, max: 300 });
const torrentCache = createTtlCache({ ttlMs: 30 * 60 * 1000, max: 300 });

export function buildSearchUrl(baseUrl, query, start = 0) {
  const url = new URL('/forum/tracker.php', baseUrl);
  url.searchParams.set('nm', query);
  if (start > 0) url.searchParams.set('start', String(start));
  return url.toString();
}

export function isCloudflareChallenge(html) {
  return CF_CHALLENGE_RE.test(String(html || ''));
}

function pick(regexes, text) {
  for (const regex of regexes) {
    const match = regex.exec(text);
    if (match) return match;
  }
  return null;
}

/** Разбирает выдачу tracker.php RuTracker (разметка меняется — парсер терпимый). */
export function parseSearchRows(html) {
  const rows = [];
  for (const match of String(html).matchAll(ROW_RE)) {
    const topicId = Number(match[1]);
    const row = match[2];
    const title = pick([TITLE_RE, FALLBACK_TITLE_RE], row);
    if (!title) continue;

    const size = pick([SIZE_RE], row) || pick([SIZE_FALLBACK_RE], row);
    const seeders = pick([SEEDERS_RE, SEEDERS_FALLBACK_RE], row);
    const leechers = pick([LEECHERS_RE], row);

    rows.push({
      tracker: 'rutracker',
      topicId,
      downloadId: topicId,
      title: stripTags(title[1]),
      category: '',
      sizeBytes: Number(size && size[1]) || 0,
      seeders: Number(seeders && seeders[1]) || 0,
      leechers: Number(leechers && leechers[1]) || 0,
      added: '',
    });
  }
  return rows;
}

export function parseTorrent(buf) {
  const { root, infoRange } = decodeTorrent(buf);
  const files = torrentFiles(root);
  return {
    infoHash: infoHashOf(buf, infoRange),
    name: torrentName(root),
    files,
    trackers: torrentTrackers(root),
    totalBytes: files.reduce((sum, file) => sum + file.length, 0),
  };
}

/**
 * RuTracker закрыт Cloudflare-челленджем для анонимных запросов, поэтому провайдер
 * работает только с cookie авторизованной браузерной сессии (bb_data + cf_clearance).
 */
export function createRutrackerProvider(config) {
  const { baseUrl, cookieFile, enabled } = config.rutracker;
  const staticCookie = config.rutracker.cookie || '';
  const staticUserAgent = config.rutracker.userAgent || '';
  const isEnabled = Boolean(enabled);
  const timeoutMs = config.timeoutMs;

  /** Cookies читаются на каждый запрос (с кешем по mtime): харвестер обновляет файл на лету. */
  function credentials() {
    if (staticCookie) return { cookie: staticCookie, userAgent: staticUserAgent };
    return readCookieFile(cookieFile);
  }

  const headers = ({ cookie, userAgent }) => ({
    cookie,
    referer: `${baseUrl}/forum/index.php`,
    ...(userAgent ? { 'user-agent': userAgent } : {}),
  });

  async function requestBuffer(url) {
    const creds = credentials();
    if (!creds.cookie) {
      const error = new Error(
        'rutracker: нет cookies. Запустите tools\\get-rutracker-cookie.cmd (вход в браузере) или задайте RUTRACKER_COOKIE.',
      );
      error.code = 'RT_NO_COOKIE';
      throw error;
    }
    const response = await fetchBuffer(url, { timeoutMs, headers: headers(creds) });

    const html = decodeHtml(response.buf, response.headers.get('content-type') || '');
    if (response.status === 403 || isCloudflareChallenge(html)) {
      const error = new Error(
        'rutracker: Cloudflare-челлендж. Обновите RUTRACKER_COOKIE (bb_data + cf_clearance) из браузера.',
      );
      error.code = 'RT_CHALLENGE';
      throw error;
    }
    if (response.status !== 200) throw new Error(`rutracker HTTP ${response.status}`);
    return { response, html };
  }

  async function search(query, start = 0) {
    const url = buildSearchUrl(baseUrl, query, start);
    const cached = searchCache.get(url);
    if (cached) return cached;
    const { html } = await requestBuffer(url);
    const rows = parseSearchRows(html);
    searchCache.set(url, rows);
    return rows;
  }

  async function info(candidate) {
    const cacheKey = `${baseUrl}|${candidate.downloadId}`;
    const cached = torrentCache.get(cacheKey);
    if (cached) return cached;

    const url = `${baseUrl}/forum/dl.php?t=${candidate.downloadId}`;
    const response = await fetchBuffer(url, { timeoutMs, headers: headers(credentials()) });
    const contentType = response.headers.get('content-type') || '';
    if (response.status !== 200 || !/bittorrent/i.test(contentType)) {
      throw new Error(`rutracker torrent HTTP ${response.status} (${contentType}) — нужны валидные cookies`);
    }
    const parsed = parseTorrent(response.buf);
    parsed.blob = response.buf;
    torrentCache.set(cacheKey, parsed);
    return parsed;
  }

  return {
    id: 'rutracker',
    label: 'RuTracker',
    enabled: isEnabled,
    search,
    info,
  };
}
