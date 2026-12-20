/** Минимальный bencode-энкодер для тестов. */
export function encode(value) {
  if (typeof value === 'number') return Buffer.from(`i${value}e`, 'ascii');
  if (typeof value === 'string') {
    const buf = Buffer.from(value, 'utf8');
    return Buffer.concat([Buffer.from(`${buf.length}:`, 'ascii'), buf]);
  }
  if (Array.isArray(value)) {
    return Buffer.concat([Buffer.from('l', 'ascii'), ...value.map(encode), Buffer.from('e', 'ascii')]);
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const parts = [Buffer.from('d', 'ascii')];
    for (const key of keys) parts.push(encode(key), encode(value[key]));
    parts.push(Buffer.from('e', 'ascii'));
    return Buffer.concat(parts);
  }
  throw new TypeError(`cannot encode ${typeof value}`);
}
