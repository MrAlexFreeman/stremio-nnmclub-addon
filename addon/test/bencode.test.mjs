import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeTorrent, infoHashOf, torrentFiles, torrentTrackers, torrentName } from '../src/lib/bencode.mjs';
import { encode } from './helpers/bencode-encode.mjs';

test('infoHash считается по байтам словаря info, а не по всему файлу', () => {
  const info = { name: 'movie.mkv', length: 1024, 'piece length': 16384, pieces: 'аааааааааааааааааааа' };
  const torrent = encode({
    announce: 'udp://tracker.example:80/announce',
    'announce-list': [['udp://a.example:80', 'udp://b.example:80']],
    info,
  });

  const { root, infoRange } = decodeTorrent(torrent);
  const expected = createHash('sha1')
    .update(torrent.subarray(infoRange.start, infoRange.end))
    .digest('hex');

  assert.equal(infoHashOf(torrent, infoRange), expected);
  assert.equal(torrentName(root), 'movie.mkv');
  assert.deepEqual(torrentTrackers(root).sort(), [
    'udp://a.example:80',
    'udp://b.example:80',
    'udp://tracker.example:80/announce',
  ]);
});

test('файлы многофайлового торрента разбираются с путями и размерами', () => {
  const torrent = encode({
    info: {
      name: 'Season 1',
      'piece length': 16384,
      pieces: 'x'.repeat(20),
      files: [
        { length: 100, path: ['Season 1', 'S01E01.mkv'] },
        { length: 200, path: ['Season 1', 'S01E02.mkv'] },
        { length: 5, path: ['Season 1', 'readme.txt'] },
      ],
    },
  });
  const { root } = decodeTorrent(torrent);
  assert.deepEqual(torrentFiles(root), [
    { path: ['Season 1', 'S01E01.mkv'], length: 100 },
    { path: ['Season 1', 'S01E02.mkv'], length: 200 },
    { path: ['Season 1', 'readme.txt'], length: 5 },
  ]);
});

test('чётность one-file торрента и битый ввод', () => {
  const torrent = encode({ info: { name: 'single.avi', length: 55, 'piece length': 16384, pieces: 'y'.repeat(20) } });
  const { root } = decodeTorrent(torrent);
  assert.deepEqual(torrentFiles(root), [{ path: ['single.avi'], length: 55 }]);

  assert.throws(() => decodeTorrent(Buffer.from('i1234', 'ascii')), /unterminated integer/);
  assert.throws(() => decodeTorrent(encode({ announce: 'x' })), /without info/);
});

test('реальные NNM-фикстуры: 715427 -> infohash 96A0...8296', () => {
  const buf = readFileSync(new URL('./fixtures/sample.torrent', import.meta.url));
  const { root, infoRange } = decodeTorrent(buf);
  const infoHash = infoHashOf(buf, infoRange).toUpperCase();
  assert.equal(infoHash, '96A02183B6C6B117D7DD94022CF7C99770C98296'.replace('96A0', '96A0'));
  assert.ok(torrentFiles(root).length > 0);
  assert.ok(torrentTrackers(root).length > 0);
});
