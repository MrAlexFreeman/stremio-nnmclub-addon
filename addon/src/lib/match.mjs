const VIDEO_EXTENSIONS = new Set(['mkv', 'mp4', 'avi', 'm4v', 'mov', 'ts', 'm2ts', 'webm', 'wmv', 'mpg', 'mpeg', 'vob']);

export function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\u00ab\u00bb"'«»`]/g, '')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim();
}

export function tokenize(value) {
  return normalizeText(value)
    .split(' ')
    .filter((token) => token.length >= 2);
}

export function extensionOf(path) {
  const name = Array.isArray(path) ? path[path.length - 1] : path;
  const match = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return match ? match[1].toLowerCase() : '';
}

export function isVideoFile(path) {
  return VIDEO_EXTENSIONS.has(extensionOf(path));
}

export function isSampleFile(path) {
  const name = Array.isArray(path) ? path.join('/') : String(path || '');
  return /(^|[/_.\s-])sample([/_.\s-]|$)/i.test(name);
}

export function extractYear(text) {
  const matches = [...String(text || '').matchAll(/\(?(19\d{2}|20\d{2})\)?/g)].map((m) => Number(m[1]));
  const plausible = matches.filter((year) => year >= 1900 && year <= 2100);
  return plausible.length ? plausible[0] : 0;
}

/**
 * Доля токенов запроса, найденных в кандидате (0..1).
 * Запрос — название тайтла, кандидат — заголовок раздачи.
 */
export function titleScore(query, candidate) {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return 0;
  const candidateText = ` ${normalizeText(candidate)} `;
  const matched = queryTokens.filter((token) => candidateText.includes(token)).length;
  return matched / queryTokens.length;
}

/** Совпадение года: точное — 1, ±1 — 0.7, иначе 0. */
export function yearScore(expectedYear, candidateText) {
  if (!expectedYear) return 0.5;
  const year = extractYear(candidateText);
  if (!year) return 0.5;
  if (year === expectedYear) return 1;
  if (Math.abs(year - expectedYear) === 1) return 0.7;
  return 0;
}

const EPISODE_PATTERNS = [
  /S(\d{1,2})[\s._-]?E(\d{1,3})/i,
  /(\d{1,2})x(\d{1,3})/i,
  /[Сс]езон[:\s]*(\d{1,2})[\s,./]*[Сс]ерия[:\s]*(\d{1,3})/i,
  /[Сс]ерия[:\s]*(\d{1,3})[\s,./]*[Сс]езон[:\s]*(\d{1,2})/i,
];

/** Ищет сезон/эпизод в имени файла или названии раздачи. */
export function parseEpisode(text) {
  const value = String(text || '');
  const sxe = EPISODE_PATTERNS[0].exec(value);
  if (sxe) return { season: Number(sxe[1]), episode: Number(sxe[2]) };
  const nxe = EPISODE_PATTERNS[1].exec(value);
  if (nxe) return { season: Number(nxe[1]), episode: Number(nxe[2]) };
  const ru = EPISODE_PATTERNS[2].exec(value);
  if (ru) return { season: Number(ru[1]), episode: Number(ru[2]) };
  const ruRev = EPISODE_PATTERNS[3].exec(value);
  if (ruRev) return { season: Number(ruRev[2]), episode: Number(ruRev[1]) };
  return null;
}

export function seasonNumberInTitle(text) {
  const value = String(text || '');
  const s = /S(\d{1,2})(?![\d])/i.exec(value);
  if (s) return Number(s[1]);
  const ru = /(\d{1,2})\s*(?:-?й\s*)?сезон/i.exec(value);
  if (ru) return Number(ru[1]);
  const ru2 = /сезон[:\s]*(\d{1,2})/i.exec(value);
  if (ru2) return Number(ru2[1]);
  return null;
}

/** Год-диапазон «(1999-2003)» → { from, to } или null. */
export function yearRange(text) {
  const match = /\(?\s*(19\d{2}|20\d{2})\s*[-–—]\s*(19\d{2}|20\d{2})\s*\)?/.exec(String(text || ''));
  if (!match) return null;
  const from = Number(match[1]);
  const to = Number(match[2]);
  return from <= to ? { from, to } : { from: to, to: from };
}

const COLLECTION_WORDS = /трилоги|trilogy|коллекц|collection|антолог|anthology|box\s*set|сборник/i;

/** Похоже ли название на сборник/франшизу, а не на отдельный тайтл. */
export function isCollectionTitle(text) {
  const value = String(text || '');
  if (COLLECTION_WORDS.test(value)) return true;
  const range = yearRange(value);
  return Boolean(range && range.to - range.from >= 1);
}

/** Диапазон сезонов в названии: «сезон 1-8», «S01-S08» → { from, to } или null. */
export function seasonRangeInTitle(text) {
  const value = String(text || '');
  const ru = /(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*(?:й\s*)?сезон/i.exec(value);
  if (ru) return { from: Number(ru[1]), to: Number(ru[2]) };
  const s = /S(\d{1,2})\s*[-–—]\s*S?(\d{1,2})/i.exec(value);
  if (s) return { from: Number(s[1]), to: Number(s[2]) };
  const ru2 = /сезон[ыа]?\s*(\d{1,2})\s*[-–—]\s*(\d{1,2})/i.exec(value);
  if (ru2) return { from: Number(ru2[1]), to: Number(ru2[2]) };
  return null;
}

/** Индекс самого большого видеофайла (или -1). */
export function largestVideoIndex(files) {
  let best = -1;
  let bestSize = 0;
  files.forEach((file, index) => {
    if (!isVideoFile(file.path) || isSampleFile(file.path)) return;
    if (file.length > bestSize) {
      bestSize = file.length;
      best = index;
    }
  });
  return best;
}

/** Индекс файла с нужным сезоном/эпизодом (или -1). */
export function findEpisodeIndex(files, { season, episode }) {
  let best = -1;
  let bestSize = 0;
  files.forEach((file, index) => {
    if (!isVideoFile(file.path) || isSampleFile(file.path)) return;
    const parsed = parseEpisode(file.path.join(' '));
    if (!parsed) return;
    if (parsed.season !== season || parsed.episode !== episode) return;
    if (file.length > bestSize) {
      bestSize = file.length;
      best = index;
    }
  });
  return best;
}
