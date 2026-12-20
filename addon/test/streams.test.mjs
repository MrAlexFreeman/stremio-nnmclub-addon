import test from 'node:test';
import assert from 'node:assert/strict';
import { collectProviderStreams, parseStremioId, buildQueries, scoreCandidate } from '../src/streams.mjs';

const movieMeta = { name: 'The Matrix', originalName: 'The Matrix', year: 1999 };

function fakeProvider({ rows, torrents }) {
  return {
    id: 'nnm',
    label: 'NNM',
    enabled: true,
    search: async () => rows,
    info: async (candidate) => torrents[candidate.downloadId],
  };
}

const matrixRow = {
  tracker: 'nnm',
  topicId: 1,
  downloadId: 10,
  title: 'Матрица / The Matrix (1999) UHD BDRip [H.265/2160p]',
  seeders: 42,
  sizeBytes: 24 * 1024 ** 3,
};

const matrixTorrent = {
  infoHash: 'a'.repeat(40),
  name: 'The.Matrix.1999.mkv',
  files: [{ path: ['The.Matrix.1999.mkv'], length: 24 * 1024 ** 3 }],
  trackers: ['udp://tracker.example:80/announce'],
  totalBytes: 24 * 1024 ** 3,
};

test('id Stremio разбирается на imdb/сезон/эпизод', () => {
  assert.deepEqual(parseStremioId('tt0133093'), { imdbId: 'tt0133093', season: null, episode: null });
  assert.deepEqual(parseStremioId('tt0944947:1:2'), { imdbId: 'tt0944947', season: 1, episode: 2 });
});

test('запросы для кино и сериала', () => {
  assert.deepEqual(buildQueries(movieMeta, null), ['The Matrix 1999']);
  const series = buildQueries({ name: 'Game of Thrones', originalName: '', year: 2011 }, 1);
  assert.ok(series.includes('Game of Thrones S01'));
  assert.ok(series.includes('Game of Thrones сезон 1'));
});

test('скор отбрасывает чужой год и чужие названия', () => {
  assert.ok(scoreCandidate(matrixRow, movieMeta, {}) > 0.5);
  assert.equal(scoreCandidate({ ...matrixRow, title: 'Совсем другой фильм (2015)' }, movieMeta, {}), 0);
});

test('кино: стрим содержит infohash, источники и hints', async () => {
  const provider = fakeProvider({ rows: [matrixRow], torrents: { 10: matrixTorrent } });
  const streams = await collectProviderStreams(provider, ['The Matrix 1999'], movieMeta, {});

  assert.equal(streams.length, 1);
  const [stream] = streams;
  assert.equal(stream.infoHash, 'a'.repeat(40));
  assert.equal(stream.fileIdx, 0);
  assert.ok(stream.sources.includes(`dht:${'a'.repeat(40)}`));
  assert.ok(stream.sources.includes('tracker:udp://tracker.example:80/announce'));
  assert.equal(stream.behaviorHints.filename, 'The.Matrix.1999.mkv');
  assert.match(stream.name, /^NNM /);
  assert.ok(stream.behaviorHints.videoSize > 0);
});

test('сериал: fileIdx указывает на нужную серию', async () => {
  const row = {
    tracker: 'nnm',
    topicId: 2,
    downloadId: 20,
    title: 'Игра престолов / Game of Thrones (2011) [S01] WEB-DL 1080p',
    seeders: 10,
    sizeBytes: 10 * 1024 ** 3,
  };
  const torrent = {
    infoHash: 'b'.repeat(40),
    name: 'Game.of.Thrones.S01',
    files: [
      { path: ['S01E01.mkv'], length: 2 * 1024 ** 3 },
      { path: ['S01E02.mkv'], length: 2 * 1024 ** 3 },
    ],
    trackers: [],
    totalBytes: 4 * 1024 ** 3,
  };
  const provider = fakeProvider({ rows: [row], torrents: { 20: torrent } });
  const meta = { name: 'Game of Thrones', originalName: '', year: 2011 };
  const streams = await collectProviderStreams(provider, ['Game of Thrones S01'], meta, { season: 1, episode: 2 });

  assert.equal(streams.length, 1);
  assert.equal(streams[0].fileIdx, 1);
  assert.equal(streams[0].behaviorHints.videoSize, 2 * 1024 ** 3);
});

test('сериал: сезонный пак без нужной серии не попадает в выдачу', async () => {
  const row = {
    tracker: 'nnm',
    topicId: 3,
    downloadId: 30,
    title: 'Сериал / Some Show (2020) [S01] WEB-DL',
    seeders: 5,
    sizeBytes: 5 * 1024 ** 3,
  };
  const torrent = {
    infoHash: 'c'.repeat(40),
    files: [
      { path: ['S01E01.mkv'], length: 2 * 1024 ** 3 },
      { path: ['S01E02.mkv'], length: 2 * 1024 ** 3 },
    ],
    trackers: [],
  };
  const provider = fakeProvider({ rows: [row], torrents: { 30: torrent } });
  const meta = { name: 'Some Show', originalName: '', year: 2020 };
  const streams = await collectProviderStreams(provider, ['Some Show S01'], meta, { season: 1, episode: 5 });
  assert.equal(streams.length, 0);
});
