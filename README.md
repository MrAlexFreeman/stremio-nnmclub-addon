# NNM + RuTracker — торрент-аддон для Stremio 5

Локальный Stremio-аддон: ищет раздачи на **NNM-Club** (и **RuTracker**, если заданы cookies браузера)
по названию фильма или сериала, скачивает `.torrent`, считает `infoHash` / `fileIdx` и отдаёт
готовые стримы встроенному торрент-движку Stremio. Дальше Stremio сам качает нужные куски,
кэширует и играет (libmpv). Никаких сторонних сервисов и зависимостей — только Node.js 20+.

```
Stremio UI ── /stream/movie/tt0133093.json ──► этот аддон
                                                  │ Cinemeta: название/год
                                                  │ NNM-Club / RuTracker: поиск → .torrent
                                                  ▼
                            { infoHash, fileIdx, sources[] }
                                                  ▼
                       Stremio engine (127.0.0.1:11470) → Range-раздача → mpv
```

## Возможности

- **NNM-Club**: анонимный поиск, страницы windows-1251, `.torrent` без логина, bencode → SHA-1(info) = `infoHash`.
- **RuTracker**: через cookies живой браузерной сессии (`cf_clearance` + `bb_data`/`bb_session`), поиск для гостей запрещён.
- Сериалы: выбирается файл нужной серии (`S01E02` / «Сезон 1 Серия 2»), сборники отбрасываются для одиночных фильмов.
- Скоринг по названию/году/сидам, качество в подписи (`1080p BDRip HEVC`), размер и число сидов в описании.
- **Prewarm**: вместе со списком стримов аддон отдаёт движку Stremio сам `.torrent`
  (`POST 127.0.0.1:11470/create {blob:hex}`) — метаданные и трекеры раздачи появляются мгновенно,
  без 1–2 минут ожидания `ut_metadata` у пиров. Замер: `create` 103 141 мс → 10 мс.
- Автоопределение системного прокси/VPN для HTTP-запросов (см. ниже).
- Кэш поиска 5 минут, торрентов 30 минут, ответов стримов 60 секунд. Дедупликация по `infoHash:fileIdx`.

## Требования

- Windows 10/11 x64, **Stremio 5.x** для Windows (desktop, встроенный торрент-движок).
- **Node.js 20+** (проверено на 24.x).
- Для RuTracker — аккаунт на rutracker.org и любой Chromium-браузер (Chrome / Edge / Yandex) для получения cookies.

## Быстрый старт (Windows)

1. Скачать репозиторий (Code → Download ZIP) и распаковать, например в `D:\StremioFree`.
2. Запустить **`start-addon.cmd`** — поднимется сервер на `http://127.0.0.1:7331` и откроется manifest.
   (Консольный вариант: `addon.cmd`.)
3. В Stremio: **Дополнения → Добавить дополнение** → вставить
   `http://127.0.0.1:7331/manifest.json` → **Установить**.
4. Открыть фильм/сериал → в списке источников появится группа **NNM + RuTracker** →
   выбрать стрим → смотреть.

Проверка, что аддон жив, без Stremio:

```powershell
Invoke-RestMethod http://127.0.0.1:7331/health
Invoke-RestMethod http://127.0.0.1:7331/stream/movie/tt0133093.json |
  ForEach-Object streams | Format-Table name,title,infoHash,fileIdx
```

### Автозагрузка

Создать ярлык в `shell:startup` (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`)
на `wscript.exe` с аргументом `"<путь>\addon-hidden.vbs"` — аддон будет стартовать скрыто при входе в Windows.
Или запустить `start-addon.cmd` вручную после перезагрузки.

## Настройка (переменные окружения)

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `7331` | порт локального сервера |
| `HOST` | `127.0.0.1` | адрес прослушивания |
| `MAX_RESULTS` | `12` | сколько стримов отдавать |
| `TIMEOUT_MS` | `15000` | таймаут запросов к трекерам |
| `NNM_DISABLED` | — | `1` — выключить NNM |
| `NNM_BASE` | `https://nnmclub.to` | зеркало NNM |
| `RUTRACKER_DISABLED` | — | `1` — выключить RuTracker |
| `RUTRACKER_BASE` | `https://rutracker.org` | зеркало RuTracker |
| `RUTRACKER_COOKIE` | — | строка cookie для RuTracker (альтернатива файлу) |
| `RUTRACKER_UA` | — | User-Agent, с которым снят `cf_clearance` |
| `RUTRACKER_COOKIE_FILE` | `addon/.rutracker-cookies.json` | файл cookies (обновляется харвестером на лету) |
| `PROXY_URL` | — | прокси для HTTP аддона; если не задан — берётся системный (WinINET) |
| `STREMIO_ENGINE` | `http://127.0.0.1:11470` | адрес торрент-движка Stremio (для prewarm) |
| `PREWARM_LIMIT` | `5` | сколько торрентов прогревать на один запрос |

### Прокси / VPN

`addon.cmd` сам читает системный прокси Windows (`HKCU\...\Internet Settings\ProxyServer`) и запускает
Node с `NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY`. Это важно: напрямую с российских провайдеров
`nnmclub.to` отдаёт страницы по 4–10 секунд (а параллельные запросы вовсе отваливаются по таймауту),
через локальный прокси — ~0.5 с. `NODE_USE_ENV_PROXY` читается только при старте процесса, поэтому
задавать его из кода бесполезно.

Если автопоиск прокси не сработал — задайте явно перед запуском:

```powershell
$env:PROXY_URL = 'http://127.0.0.1:2080'   # адрес вашего HTTP/SOCKS-прокси (SOCKS не поддерживается fetch)
.\start-addon.cmd
```

`NO_PROXY=localhost,127.0.0.1,::1` выставляется лаунчером автоматически.

## RuTracker: cookies браузера

С этой машины (и многих российских) rutracker.org закрыт Cloudflare-челленджем
(`403 cf-mitigated: challenge` на `tracker.php` / `dl.php`), поиск к тому же запрещён гостям.
Нужны cookies **живой браузерной сессии**: `cf_clearance`, `bb_data` (или `bb_session`).

1. Запустить `addon\tools\get-rutracker-cookie.cmd`.
2. Откроется Chrome с отдельным профилем на странице rutracker.org — **войти в аккаунт** (один раз).
3. Скрипт сам дождётся прохождения Cloudflare, заберёт cookies через Chrome DevTools Protocol,
   проверит `tracker.php` и сохранит `addon\.rutracker-cookies.json` (User-Agent + cookie).
   Аддон подхватывает файл на лету (кеш по mtime), перезапуск не нужен.
4. Когда `cf_clearance` протухнет (в логе аддона будут ошибки Cloudflare) — повторить шаг 1:
   профиль уже хранит вход, логиниться заново не придётся.

Альтернатива вручную: DevTools → Network → любой запрос к rutracker.org → скопировать заголовок
`Cookie` целиком (и User-Agent) в `RUTRACKER_COOKIE` / `RUTRACKER_UA`.

Без cookies провайдер RuTracker просто ничего не возвращает; NNM работает без него.

## Как это работает

- `tt-Id` → **Cinemeta** (`v3-cinemeta.strem.io`) — название, оригинальное название, год.
- Поиск на трекере (`/forum/tracker.php?nm=...`), разбор выдачи, скоринг по названию/году/сезону/сидам.
- Скачивание `.torrent` (`download.php?id=` у NNM, `dl.php?t=` у RuTracker), bencode-парсинг,
  `infoHash = SHA-1(сырой bencode-словарь info)`, `fileIdx` — индекс файла в `info.files` (или 0 для однофайлового).
- Ответ Stremio: `{ "streams": [ { name, title, infoHash, fileIdx, sources, behaviorHints } ] }`.
  **Важно:** в ответе не должно быть других ключей кроме `streams` — `stremio-core` считает ключи
  `streams`/`meta`/`metas`… взаимоисключающими и молча выбрасывает ответ с двумя такими ключами.
- Prewarm: `POST http://127.0.0.1:11470/create` с `{ "blob": "<hex .torrent>" }` для первых ~5 кандидатов —
  движок заранее сохраняет метаданные и использует родные трекеры раздачи.

### HTTP API аддона

| Путь | Что возвращает |
|---|---|
| `GET /manifest.json` | манифест Stremio-аддона |
| `GET /health` | `{status:"ok", providers:[...]}` |
| `GET /stream/movie/{imdbId}.json` | стримы фильма |
| `GET /stream/series/{imdbId}:{season}:{episode}.json` | стримы серии |

## Структура

```
addon.cmd                 ядро запуска: находит системный прокси, поднимает node
start-addon.cmd           «одна кнопка»: запуск + открывает manifest
addon-hidden.vbs          скрытый запуск (для автозагрузки)
addon/
  bin/start.mjs           запуск сервера
  src/config.mjs          env-конфиг, cookies из файла, прокси
  src/server.mjs          HTTP-роуты аддона
  src/streams.mjs         Cinemeta → провайдеры → стримы, prewarm
  src/manifest.mjs        манифест
  src/cinemeta.mjs        метаданные тайтла
  src/providers/nnm.mjs   NNM-Club: поиск, .torrent, bencode
  src/providers/rutracker.mjs  RuTracker: то же через cookies
  src/lib/*               bencode/infoHash, http, html, кэш, матчинг, качество
  tools/rutracker-cookie.mjs    харвестер cookies через Chrome DevTools (CDP)
  tools/get-rutracker-cookie.cmd
  test/                   25 тестов (node --test) + фикстуры
docs/ANALYSIS.md          разбор установщика Stremio 5.0.26 и движка торрентов
```

## Тесты

```powershell
cd addon
node --test "test/*.test.mjs"      # или npm test
```

25 тестов: bencode/infoHash, парсер выдачи NNM и RuTracker, скоринг названий/годов/сезонов,
выбор fileIdx, дедупликация и формат стримов.

## Ограничения

- Скорость зависит от доступности пиров: Stremio подключается к пирам из трекеров раздачи и DHT.
  Если провайдер режет P2P — поможет VPN/TUN-режим.
- Сезонные паки без `SxxExx` в имени файла не отдаются (лучше не угадывать серию).
- Ищутся только `movie`/`series` с IMDb-id (`tt...`); название берётся из Cinemeta.
- RuTracker без аккаунта бесполезен.
- Аддон слушает только `127.0.0.1` и никуда не отправляет ваши данные, кроме запросов к
  Cinemeta и самим трекерам.

## Лицензия

MIT — см. [LICENSE](LICENSE).

> Проект для личного использования. Ответственность за соблюдение законодательства вашей
> юрисдикции и правил трекеров лежит на пользователе.
