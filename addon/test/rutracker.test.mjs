import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSearchUrl, isCloudflareChallenge, parseSearchRows } from '../src/providers/rutracker.mjs';

const html = readFileSync(new URL('./fixtures/rutracker-search.html', import.meta.url), 'utf8');

test('RuTracker: строка поиска и пагинация', () => {
  const url = new URL(buildSearchUrl('https://rutracker.org', 'матрица', 50));
  assert.equal(url.pathname, '/forum/tracker.php');
  assert.equal(url.searchParams.get('nm'), 'матрица');
  assert.equal(url.searchParams.get('start'), '50');
});

test('RuTracker: разбор выдачи — id темы, title, размер, сиды', () => {
  const rows = parseSearchRows(html);
  assert.equal(rows.length, 2);

  const [first] = rows;
  assert.equal(first.tracker, 'rutracker');
  assert.equal(first.topicId, 6188888);
  assert.equal(first.downloadId, 6188888);
  assert.match(first.title, /The Matrix \(1999\)/);
  assert.equal(first.sizeBytes, 73413618673);
  assert.equal(first.seeders, 23);
  assert.equal(first.leechers, 1);
});

test('RuTracker: челлендж Cloudflare распознаётся', () => {
  assert.equal(isCloudflareChallenge('<title>Just a moment...</title>'), true);
  assert.equal(isCloudflareChallenge('<html><body>normal page</body></html>'), false);
});
