# Stremio 5.0.26 + NNM-Club / RuTracker: разбор и рабочая сборка

Дата: 2026-11-07. Всё ниже проверено на этой машине, а не пересказано из интернета.

---

## 1. Что внутри `StremioSetup-v5.0.26_x64.exe`

| Параметр | Значение (проверено) |
|---|---|
| Размер | 73 200 760 байт |
| SHA-256 | `9CD71C1C7B779D1EF9C9238ADC13DBB636F7422204DB630940238CFE96BFCC5D` |
| Формат | **Inno Setup 6.4.3 (unicode)**, не NSIS и не Electron-builder |
| Подпись | Authenticode, **Valid**, `CN=Smart Code OOD` (Sofia, BG), цепочка до `Sectigo Public Code Signing CA R36`, срок 24.10.2024 – 25.10.2027 |
| ProductName / Version | Stremio / **5.0.26**, Copyright © 2026 Smart Code OOD |
| Содержимое | ровно 16 файлов в `app\` |

Состав (номинальный размер / факт. байты):

| Файл | Что это |
|---|---|
| `stremio-shell-ng.exe` 4.48 MiB | нативная оболочка (Rust) на **WebView2**; FileVersion **5.0.26** |
| `stremio-runtime.exe` 20.8 MiB | встроенный **Node.js 18.12.1** для серверной части |
| `server.js` 6.45 MiB | webpack-бандл **stremio-server** (~1325 модулей) |
| `libmpv-2.dll` 112 MiB | плеер **mpv** — им и играет видео |
| `ffmpeg.exe`, `ffprobe.exe` + `avcodec/avformat/avfilter/avutil/swresample/swscale/postproc` | транскод/ремьюкс **HLS** |
| `vcruntime140*.dll` | MSVC runtime |

Полезных «секретов» и сторонних трекеров внутри **нет**: grep по `server.js` на `nnmclub|rutracker|jackett|prowlarr` — ноль совпадений.
Это официальная сборка Stremio, а не репак с «встроенными трекерами».

Развёрнутая копия на машине: `<папка Stremio>`. Рядом же старая установка
`%LOCALAPPDATA%\Programs\Stremio` (5.0.27) — она до сих пор держит протокол `stremio://`
в реестре, поэтому ссылки-аддоны открывают именно её.

## 2. Как Stremio на самом деле стримит торрент

```
stremio-shell-ng.exe (WebView2, UI)
        │  HTTP
        ▼
stremio-runtime.exe server.js  ──  127.0.0.1:11470 (http), 12470 (https)
        ├─ POST /:infoHash/create      {torrent?, from?, guessFileIdx?, peerSearch?}  → поднять движок
        ├─ POST /create                {blob: <hex .torrent>} | {from: <http(s)://…torrent>}
        ├─ GET  /:infoHash/:fileIdx    раздача файла с Range (206) — это и играет mpv
        ├─ GET  /:infoHash/stats.json  пиры/скорость/битфилд
        └─ /hlsv2, *.m3u8, /proxy, /zip /rar /7z /tar …
```

Ключевое: **сам Stremio ничего не ищет на трекерах.** Он умеет играть торрент, если аддон отдал
`infoHash` + `fileIdx` + `sources`. Проверено по коду `server.js`:

```js
options = util._extend(EngineFS.getDefaults(infoHash), options || {})
var torrent = options.torrent || "magnet:?xt=urn:btih:" + infoHash
var peerSources = ((torrent||{}).announce||[]).length
  ? torrent.announce.map(s => "tracker:"+s).concat("dht:"+infoHash)   // трекеры из .torrent!
  : options.peerSearch.sources;                                        // иначе — дефолтные трекеры
```

Отсюда важный вывод: если движку дать только `infoHash`, он берёт **дефолтные публичные трекеры**
и тянет метаданные у пиров. Если дать сам `.torrent` (`POST /create {blob}`) — он сразу получает
и список файлов, и трекеры раздачи. Второй путь в разы быстрее (см. §4).

Кэш: `<cacheRoot>\stremio-cache\<infoHash>\{0,bitfield,cache}` (лимит 2 ГБ из настроек),
`cache` — это и есть метаданные торрента, поэтому второй запуск той же раздачи мгновенный.

## 3. Почему «из коробки» было медленно, а RuTracker не работал

Замеры с этой машины (не теория):

| Куда | Напрямую | Через локальный прокси/VPN `127.0.0.1:<порт-прокси>` |
|---|---|---|
| `nnmclub.to` поиск | TTFB **4.4–9.8 с**, 6 параллельных запросов → `UND_ERR_CONNECT_TIMEOUT` | **0.5 с** |
| `rutracker.org` | `403`, `cf-mitigated: challenge` | `403`, `cf-mitigated: challenge` |
| `api.rutracker.org` | DNS NXDOMAIN (мёртв) | — |

- **NNM**: страницы отдаются, но по РФ-маршруту TCP/TLS сильно тормозит; пакет запросов
  растягивался на 60–100 с. Лечение — гонять HTTP аддона через системный прокси
  (`NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY`, это умеет Node 24).
- **RuTracker**: Cloudflare-челлендж на всех динамических страницах (`tracker.php`, `dl.php`),
  плюс поиск запрещён гостям. Без `cf_clearance` + `bb_data`/`bb_session` из живой браузерной
  сессии делать нечего — это не лечится заголовками.

## 4. Что собрано и почему это быстро (папка репозитория)

```
addon.cmd                 запуск ядра: находит системный прокси, поднимает nnn на 7331
start-addon.cmd           «одна кнопка» + открывает manifest
addon-hidden.vbs          скрытый запуск (используется автозагрузкой)
addon\                    сам аддон (Node, без npm-зависимостей)
  bin\start.mjs
  src\config.mjs          прокси, cookies RuTracker из файла, лимиты
  src\server.mjs          /manifest.json, /stream/{movie|series}/{id}.json
  src\streams.mjs         Cinemeta → поиск → .torrent → infoHash/fileIdx → streams[]
  src\providers\nnm.mjs   NNM: поиск (windows-1251), download.php, bencode
  src\providers\rutracker.mjs  RuTracker: то же через cookies браузера
  src\lib\*               bencode/infoHash, http, html, качество, матчинг сезонов
  tools\rutracker-cookie.mjs   харвестер cookies RuTracker через Chrome DevTools
  tools\get-rutracker-cookie.cmd
  test\                   25 тестов (node --test)
docs\REPORT.md            этот файл
```

**Главная фишка — prewarm.** Когда аддон отдаёт список стримов, он параллельно скармливает
движку Stremio сам `.torrent` (`POST http://127.0.0.1:11470/create {blob: hex}`).
Метаданные кешируются на диск, движок сразу знает трекеры раздачи.

Эффект, замеренный на «Дюна: Часть вторая» (1080p WEB-DL, 104 сида):

| | до prewarm | с prewarm |
|---|---|---|
| `POST /<hash>/create` (то, что делает клиент при клике) | **103 141 мс** | **10 мс** |
| первый GET 512 КБ | — | **30 мс**, `1a45dfa3` (EBML/MKV) |
| скорость с одного доступного пира | 0 | **~1.1 МБ/с** |

Также проверено на «Матрице» (`tt0133093`): 6 стримов за 6.9 с, повтор — 4 мс (кэш).

## 5. Как пользоваться

1. `start-addon.cmd` (или перезагрузка — автозагрузка уже прописана в
   `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`).
2. Stremio → **Аддоны** → **Добавить аддон** → вставить
   ```
   http://127.0.0.1:7331/manifest.json
   ```
   → Установить.
3. Открыть фильм/сериал → в источниках появятся строки `NNM-Club 1080p …`.
4. RuTracker (если нужен): `tools\get-rutracker-cookie.cmd` → в открывшемся окне Chrome
   войти на rutracker.org → скрипт сам сохранит cookies в `addon\.rutracker-cookies.json`,
   аддон подхватит их без перезапуска. Протух `cf_clearance` (403 в логе) — повторить.

Проверка без Stremio:

```powershell
Invoke-RestMethod http://127.0.0.1:7331/stream/movie/tt0133093.json | % streams | ft name,title,infoHash
```

## 6. Ограничения / что дальше

- **Пир-сеть**: на этой сети из 7 пиров, отданных трекером NNM, TCP-хендшейк прошёл с 1.
  Стрим идёт, но скорость зависит от того, к скольким сидам пробиваемся. Если нужна
  максимальная скорость — включить TUN/global в вашем VPN/прокси-клиенте (сейчас дефолтный маршрут идёт
  мимо VPN, через провайдера).
- **RuTracker** без аккаунта бесполезен: поиск для гостей закрыт. Нужен вход в браузере один раз
  (харвестер это делает за вас).
- `guessFileIdx`/сезонные паки: если в паке нет `SxxExx`, стрим не отдаётся (лучше не угадывать).
- Две установки Stremio: аддон ставится **в ту**, что запущена (сейчас `<папка Stremio>`,
  5.0.26). Старая 5.0.27 в `%LOCALAPPDATA%\Programs\Stremio` остаётся обработчиком `stremio://`.

---

## 7. 20.12.2026: почему NNM не показывался в UI (исправлено)

Аддон возвращал {streams:[...], meta:{name,year}}. Парсер ответов stremio-core
(ResourceResponse) считает ключи streams и meta взаимоисключающими: при
объекте с обоими ответ аддона отбрасывается целиком (даже несмотря на HTTP 200 и
валидный JSON). Теперь ответ — только {"streams":[...]}.

После исправления и перезапуска аддона в «Stremio 5.0.27» (установленная копия,
WebView2) аддон «NNM + RuTracker» установлен через UI (CDP): в списке источников
появилась группа «NNM + RuTracker» с 6 стримами. Проверено воспроизведением
«Муфаса: Король Лев» с NNM-Club: плеер идёт, движок держит 4 пира, ~1.3–1.6 МБ/с.
