import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuality, shortQualityLabel } from '../src/lib/quality.mjs';

test('качество: разрешение, источник, кодек, HDR', () => {
  const q = parseQuality('Матрица / The Matrix (1999) UHD BDRip [H.265/2160p] [4K, HDR10, DV 8.1, 10-bit]');
  assert.equal(q.resolution, '2160p');
  assert.equal(q.height, 2160);
  assert.equal(q.codec, 'HEVC');
  assert.equal(q.hdr, 'DV');
  assert.ok(q.label.includes('2160p'));
});

test('качество: 1080p WEB-DL без кодека', () => {
  const q = parseQuality('Сериал (2020) WEB-DL 1080p [x264]');
  assert.equal(q.resolution, '1080p');
  assert.equal(q.source, 'WEB-DL');
  assert.equal(q.codec, 'H.264');
  assert.equal(q.hdr, '');
});

test('качество: метка ограничена 26 символами', () => {
  const label = shortQualityLabel(parseQuality('Фильм UHD BDRemux 2160p HDR10+ HEVC DTS-HD'));
  assert.ok(label.length <= 26);
});
