import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULTS = {
  port: 7331,
  host: '127.0.0.1',
  timeoutMs: 15000,
  maxResults: 12,
};

function bool(value, fallback) {
  if (value === undefined) return fallback;
  return value !== '0' && value !== 'false' && value !== '';
}

/** Разбирает файл cookies: JSON-массив [{name,value}], строка "a=b; c=d" или {cookie, userAgent}. */
export function parseCookieFile(text) {
  const raw = String(text || '').trim();
  if (!raw) return { cookie: '', userAgent: '' };
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'string') return { cookie: parsed, userAgent: '' };
    if (Array.isArray(parsed)) {
      return {
        cookie: parsed
          .filter((item) => item && item.name)
          .map((item) => `${item.name}=${item.value}`)
          .join('; '),
        userAgent: '',
      };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        cookie: typeof parsed.cookie === 'string' ? parsed.cookie : '',
        userAgent: typeof parsed.userAgent === 'string' ? parsed.userAgent : '',
      };
    }
  } catch {
    return { cookie: raw, userAgent: '' };
  }
  return { cookie: '', userAgent: '' };
}

const fileCache = new Map();

/** Читает файл cookies с кешем по mtime — харвестер обновляет его на лету, рестарт не нужен. */
export function readCookieFile(path) {
  if (!path || !existsSync(path)) return { cookie: '', userAgent: '' };
  try {
    const mtime = statSync(path).mtimeMs;
    const cached = fileCache.get(path);
    if (cached && cached.mtime === mtime) return cached.value;
    const value = parseCookieFile(readFileSync(path, 'utf8'));
    fileCache.set(path, { mtime, value });
    return value;
  } catch {
    return { cookie: '', userAgent: '' };
  }
}

export function defaultCookieFile() {
  return join(APP_ROOT, '.rutracker-cookies.json');
}

/** Конфигурация целиком из переменных окружения. Секреты — в env или локальном файле, не в коде. */
export function loadConfig(env = process.env) {
  const cookieFile = env.RUTRACKER_COOKIE_FILE || defaultCookieFile();
  const fromFile = env.RUTRACKER_COOKIE ? { cookie: '', userAgent: '' } : readCookieFile(cookieFile);

  return {
    port: Number(env.PORT || DEFAULTS.port),
    host: env.HOST || DEFAULTS.host,
    timeoutMs: Number(env.TIMEOUT_MS || DEFAULTS.timeoutMs),
    maxResults: Number(env.MAX_RESULTS || DEFAULTS.maxResults),
    proxy: env.HTTPS_PROXY || env.HTTP_PROXY || env.ALL_PROXY || '',
    nnm: {
      enabled: bool(env.NNM_DISABLED, true),
      baseUrl: (env.NNM_BASE || 'https://nnmclub.to').replace(/\/+$/, ''),
    },
    rutracker: {
      enabled: bool(env.RUTRACKER_DISABLED, true),
      baseUrl: (env.RUTRACKER_BASE || 'https://rutracker.org').replace(/\/+$/, ''),
      cookie: env.RUTRACKER_COOKIE || fromFile.cookie,
      userAgent: env.RUTRACKER_UA || fromFile.userAgent || '',
      cookieFile,
      proxyUrl: env.RUTRACKER_PROXY || env.PROXY_URL || '',
    },
  };
}
