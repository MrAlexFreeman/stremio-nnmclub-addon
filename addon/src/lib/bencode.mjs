import { createHash } from 'node:crypto';

const E = 0x65; // 'e'
const L = 0x6c; // 'l'
const D = 0x64; // 'd'
const COLON = 0x3a; // ':'
const I = 0x69; // 'i'

function readInt(buf, pos) {
  const end = buf.indexOf(E, pos);
  if (end < 0) throw new Error('bencode: unterminated integer');
  const value = Number(buf.toString('ascii', pos, end));
  if (!Number.isFinite(value)) throw new Error('bencode: bad integer');
  return [value, end + 1];
}

function readString(buf, pos) {
  const colon = buf.indexOf(COLON, pos);
  if (colon < 0) throw new Error('bencode: missing colon');
  const len = Number(buf.toString('ascii', pos, colon));
  if (!Number.isSafeInteger(len) || len < 0) throw new Error('bencode: bad string length');
  const start = colon + 1;
  const end = start + len;
  if (end > buf.length) throw new Error('bencode: string overrun');
  return [buf.toString('utf8', start, end), end];
}

function parseValue(state, isRoot = false) {
  const { buf } = state;
  const c = buf[state.pos];
  if (c === I) {
    const [value, pos] = readInt(buf, state.pos + 1);
    state.pos = pos;
    return value;
  }
  if (c === L) {
    state.pos += 1;
    const list = [];
    while (buf[state.pos] !== E) list.push(parseValue(state));
    state.pos += 1;
    return list;
  }
  if (c === D) {
    state.pos += 1;
    const dict = Object.create(null);
    while (buf[state.pos] !== E) {
      const [key, afterKey] = readString(buf, state.pos);
      state.pos = afterKey;
      const start = state.pos;
      const value = parseValue(state);
      if (isRoot && key === 'info') state.infoRange = { start, end: state.pos };
      dict[key] = value;
    }
    state.pos += 1;
    return dict;
  }
  const [str, pos] = readString(buf, state.pos);
  state.pos = pos;
  return str;
}

/**
 * Разбирает .torrent-файл целиком и запоминает байтовый диапазон словаря `info`.
 * infoHash считается как SHA1 именно по этим байтам, поэтому диапазон обязателен.
 */
export function decodeTorrent(buf) {
  if (!Buffer.isBuffer(buf)) throw new TypeError('decodeTorrent: expected Buffer');
  const state = { buf, pos: 0, infoRange: null };
  const root = parseValue(state, true);
  if (!state.infoRange) throw new Error('bencode: torrent without info dictionary');
  return { root, infoRange: state.infoRange };
}

export function infoHashOf(buf, infoRange) {
  return createHash('sha1').update(buf.subarray(infoRange.start, infoRange.end)).digest('hex');
}

/** Список файлов торрента: [{ path: ['dir','file.mkv'], length: 123 }] */
export function torrentFiles(root) {
  const info = root && root.info;
  if (!info) return [];
  const files = Array.isArray(info.files) ? info.files : [];
  const mapped = files
    .map((f) => ({
      path: Array.isArray(f.path) ? f.path.map(String) : [],
      length: Number(f.length) || 0,
    }))
    .filter((f) => f.path.length > 0);
  if (mapped.length) return mapped;
  if (typeof info.name === 'string') return [{ path: [info.name], length: Number(info.length) || 0 }];
  return [];
}

/** Все announce-URL: основной announce + плоский announce-list. */
export function torrentTrackers(root) {
  const out = new Set();
  const tiers = root && root['announce-list'];
  if (Array.isArray(tiers)) {
    for (const tier of tiers) {
      if (!Array.isArray(tier)) continue;
      for (const url of tier) if (typeof url === 'string') out.add(url);
    }
  }
  if (root && typeof root.announce === 'string') out.add(root.announce);
  return [...out];
}

export function torrentName(root) {
  return (root && root.info && typeof root.info.name === 'string' && root.info.name) || '';
}
