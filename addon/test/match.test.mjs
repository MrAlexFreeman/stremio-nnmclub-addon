import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractYear,
  findEpisodeIndex,
  isCollectionTitle,
  largestVideoIndex,
  parseEpisode,
  seasonNumberInTitle,
  seasonRangeInTitle,
  titleScore,
  yearRange,
  yearScore,
} from '../src/lib/match.mjs';

test('годы: первый правдоподобный год из заголовка', () => {
  assert.equal(extractYear('Матрица / The Matrix (1999) UHD BDRip'), 1999);
  assert.equal(extractYear('Описание без года'), 0);
  assert.equal(extractYear('Blade Runner 2049 (2017)'), 2049);
});

test('скоринг названия и года', () => {
  assert.ok(titleScore('The Matrix', 'Матрица / The Matrix (1999) UHD BDRip') > 0.9);
  assert.ok(titleScore('The Matrix', 'Совершенно другой фильм (2001)') < 0.3);
  assert.equal(yearScore(1999, 'Матрица (1999)'), 1);
  assert.equal(yearScore(1999, 'Матрица (2000)'), 0.7);
  assert.equal(yearScore(1999, 'Матрица (2015)'), 0);
});

test('сезон и эпизод в имени файла', () => {
  assert.deepEqual(parseEpisode('Game.of.Thrones.S01E02.1080p.mkv'), { season: 1, episode: 2 });
  assert.deepEqual(parseEpisode('Сезон 2 Серия 7.mkv'), { season: 2, episode: 7 });
  assert.equal(parseEpisode('movie.mkv'), null);
  assert.equal(seasonNumberInTitle('Игра престолов / Game of Thrones (2011) [S01] WEB-DL'), 1);
  assert.equal(seasonNumberInTitle('2 сезон сериала'), 2);
  assert.equal(seasonNumberInTitle('Фильм без сезона'), null);
});

test('сборники и диапазоны лет отличаются от одиночного тайтла', () => {
  assert.equal(isCollectionTitle('Матрица: Трилогия / The Matrix: Trilogy (1999-2003)'), true);
  assert.equal(isCollectionTitle('Матрица / The Matrix (1999-2003) BDRip'), true);
  assert.equal(isCollectionTitle('Матрица / The Matrix (1999) UHD BDRip'), false);
  assert.deepEqual(yearRange('(1999-2003)'), { from: 1999, to: 2003 });
  assert.equal(yearRange('(1999)'), null);
});

test('диапазон сезонов в названии', () => {
  assert.deepEqual(seasonRangeInTitle('Игра престолов (сезон 1-8, серии 1-73)'), { from: 1, to: 8 });
  assert.deepEqual(seasonRangeInTitle('Show S01-S03 WEB-DL'), { from: 1, to: 3 });
  assert.equal(seasonRangeInTitle('Show [S02] WEB-DL'), null);
});

test('выбор файла: кино — самый большой, серия — по SxxExx', () => {
  const files = [
    { path: ['S01E01.mkv'], length: 1000 },
    { path: ['S01E02.mkv'], length: 2000 },
    { path: ['sample.mkv'], length: 9999 },
    { path: ['info.txt'], length: 5 },
  ];
  assert.equal(largestVideoIndex(files), 1);
  assert.equal(findEpisodeIndex(files, { season: 1, episode: 1 }), 0);
  assert.equal(findEpisodeIndex(files, { season: 1, episode: 3 }), -1);
});
