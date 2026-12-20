import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSearchRows, buildSearchUrl, parseTorrent } from '../src/providers/nnm.mjs';

const fixture = readFileSync(new URL('./fixtures/nnm-search.html', import.meta.url));
const html = fixture.toString('utf8');

test('поиск NNM: ссылка содержит запрос и стартовую позицию', () => {
  const base = buildSearchUrl('https://nnmclub.to', 'матрица 1999');
  const url = new URL(base);
  assert.equal(url.pathname, '/forum/tracker.php');
  assert.equal(url.searchParams.get('nm'), 'матрица 1999');
  assert.equal(url.searchParams.get('start'), null);

  const paged = new URL(buildSearchUrl('https://nnmclub.to', 'матрица', 50));
  assert.equal(paged.searchParams.get('start'), '50');
});

test('разбор страницы поиска: заголовки, размеры, сиды, download.php', () => {
  const rows = parseSearchRows(html);
  assert.ok(rows.length >= 30, `ожидали >= 30 строк, получили ${rows.length}`);

  const matrix = rows.find((row) => row.title.includes('Матрица / The Matrix (1999)'));
  assert.ok(matrix, 'в выдаче нет «Матрица / The Matrix (1999)»');
  assert.ok(matrix.topicId > 0);
  assert.ok(matrix.downloadId > 0);
  assert.ok(matrix.sizeBytes > 1024 * 1024 * 100);
  assert.ok(matrix.seeders >= 0);
  assert.ok(matrix.title.length > 10);
});

test('парсер .torrent: infohash совпадает с magnet-ссылкой раздачи', () => {
  const buf = readFileSync(new URL('./fixtures/sample.torrent', import.meta.url));
  const parsed = parseTorrent(buf);
  assert.equal(parsed.infoHash.toLowerCase(), '96a02183b6c6b117d7dd94022cf7c99770c98296');
  assert.ok(parsed.files.length > 0);
  assert.ok(parsed.trackers.length > 0);
  assert.ok(parsed.totalBytes > 0);
});
