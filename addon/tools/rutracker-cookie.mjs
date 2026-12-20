/**
 * Харвестер cookies RuTracker через Chrome DevTools Protocol.
 *
 * Зачем: rutracker.org закрыт Cloudflare-челленджем (`cf-mitigated: challenge`),
 * поэтому обычный HTTP-клиент получает 403 на tracker.php / dl.php. Обойти это
 * можно только реальным браузером: он проходит челлендж сам и получает
 * `cf_clearance`. Скрипт поднимает Chrome на отдельном профиле, ждёт, пока
 * появится валидная сессия, и забирает cookies прямо из браузера (CDP), а не из
 * зашифрованной БД — поэтому не нужен ни DPAPI, ни разблокировка профиля.
 *
 * Использование:
 *   node tools/rutracker-cookie.mjs [--url https://rutracker.org/forum/index.php]
 *                                   [--timeout 300] [--browser chrome|edge|yandex]
 *
 * Результат: addon/.rutracker-cookies.json — аддон подхватывает его на лету.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COOKIE_FILE = process.env.RUTRACKER_COOKIE_FILE || join(APP_ROOT, '.rutracker-cookies.json');
const PROFILE_DIR = process.env.RUTRACKER_BROWSER_PROFILE || join(dirname(APP_ROOT), '.rutracker-browser');
const DEBUG_PORT = Number(process.env.RUTRACKER_DEBUG_PORT || 9339);
const TARGET_URL = 'https://rutracker.org/forum/index.php';

const argv = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};
const pageUrl = argValue('--url', TARGET_URL);
const timeoutSec = Number(argValue('--timeout', '300'));
const domain = argValue('--domain', new URL(pageUrl).hostname.replace(/^www\./, ''));
const domainRe = new RegExp(`(^|\\.)${domain.replace(/\./g, '\\.')}$`);

const BROWSERS = {
  chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ],
  edge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
  yandex: ['C:\\Program Files\\Yandex\\YandexBrowser\\Application\\browser.exe'],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pickBrowser() {
  const wanted = argValue('--browser', process.env.RUTRACKER_BROWSER || '');
  const order = wanted ? [wanted] : ['chrome', 'edge', 'yandex'];
  for (const name of order) {
    for (const path of BROWSERS[name] || []) {
      if (existsSync(path)) return { name, path };
    }
  }
  throw new Error('Не найден Chrome / Edge / Yandex. Укажите --browser или поставьте Chrome.');
}

async function waitForCdp() {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (res.ok) {
        const json = await res.json();
        if (json.webSocketDebuggerUrl) return json.webSocketDebuggerUrl;
      }
    } catch {
      // браузер ещё поднимается
    }
    await sleep(500);
  }
  throw new Error(`CDP на порту ${DEBUG_PORT} не поднялся. Возможно, другой Chrome уже держит этот профиль.`);
}

/** Минимальный CDP-клиент поверх встроенного в Node WebSocket. */
class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.sessionId = null;
  }

  connect() {
    return new Promise((resolvePromise, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolvePromise());
      ws.addEventListener('error', (event) => reject(new Error(`CDP socket error: ${event.message || 'unknown'}`)));
      ws.addEventListener('message', (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (message.id && this.pending.has(message.id)) {
          const { resolve: ok, reject: fail } = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) fail(new Error(`${message.error.message} (${message.error.code})`));
          else ok(message.result);
        }
      });
    });
  }

  send(method, params = {}, sessionId = this.sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((ok, fail) => {
      this.pending.set(id, { resolve: ok, reject: fail });
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          fail(new Error(`CDP timeout: ${method}`));
        }
      }, 20000);
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // уже закрыт
    }
  }
}

async function attachToPage(cdp) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const page = targetInfos.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'));
    if (page) {
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
      cdp.sessionId = sessionId;
      return page;
    }
    await sleep(500);
  }
  throw new Error('Не нашёл вкладку браузера');
}

const COOKIE_KEYS = ['cf_clearance', 'bb_data', 'bb_session', 'bb_t', 'bb_uid', 'bb_lastvisit', 'bb_ssl'];

function relevantCookies(cookies) {
  const now = Date.now() / 1000;
  return cookies.filter(
    (cookie) => domainRe.test(cookie.domain) && (!cookie.expires || cookie.expires === -1 || cookie.expires > now),
  );
}

function buildCookieHeader(cookies) {
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
}

function describe(cookies) {
  const names = new Set(cookies.map((cookie) => cookie.name));
  return COOKIE_KEYS.filter((key) => names.has(key)).join(', ') || 'нет ключевых cookies';
}

async function verify(cookie, userAgent) {
  const origin = new URL(pageUrl).origin;
  const headers = { cookie, 'user-agent': userAgent, referer: `${origin}/forum/index.php` };
  const res = await fetch(`${origin}/forum/tracker.php?nm=matrix`, { headers });
  const text = await res.text();
  const challenged = res.status === 403 || /just a moment|challenge-platform|cf-mitigated/i.test(text.slice(0, 4000));
  return { status: res.status, challenged, bytes: text.length };
}

async function main() {
  const browser = pickBrowser();
  console.log(`[i] Браузер: ${browser.path}`);
  console.log(`[i] Профиль: ${PROFILE_DIR}`);
  mkdirSync(PROFILE_DIR, { recursive: true });

  const child = spawn(
    browser.path,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate',
      '--start-maximized',
      pageUrl,
    ],
    { detached: true, stdio: 'ignore' },
  );
  child.unref();

  console.log('[i] Жду браузер...');
  const wsUrl = await waitForCdp();
  const cdp = new Cdp(wsUrl);
  await cdp.connect();
  const page = await attachToPage(cdp);
  console.log(`[i] Вкладка: ${page.url}`);

  await cdp.send('Network.enable');
  const uaResult = await cdp.send('Runtime.evaluate', {
    expression: 'navigator.userAgent',
    returnByValue: true,
  });
  const userAgent = String(uaResult.result && uaResult.result.value ? uaResult.result.value : '');

  console.log('[i] Жду сессию RuTracker + Cloudflare clearance.');
  console.log('    Если открылась форма входа — войдите в аккаунт (один раз).');

  const deadline = Date.now() + timeoutSec * 1000;
  let best = null;
  while (Date.now() < deadline) {
    const { cookies } = await cdp.send('Network.getAllCookies');
    const mine = relevantCookies(cookies);
    if (mine.length) {
      best = mine;
      const check = await verify(buildCookieHeader(mine), userAgent);
      if (!check.challenged && check.status === 200) {
        const payload = {
          cookie: buildCookieHeader(mine),
          userAgent,
          updatedAt: new Date().toISOString(),
          source: `cdp:${browser.name}`,
        };
        writeFileSync(COOKIE_FILE, JSON.stringify(payload, null, 2), 'utf8');
        console.log('');
        console.log(`[+] Готово: cookies сохранены в ${COOKIE_FILE}`);
        console.log(`    Ключи: ${describe(mine)}`);
        console.log(`    Проверка tracker.php: HTTP ${check.status}, ${check.bytes} байт`);
        if (!mine.some((c) => c.name === 'bb_data' || c.name === 'bb_session')) {
          console.log('[!] Внимание: нет bb_data/bb_session — вы не вошли в аккаунт.');
          console.log('    Поиск RuTracker для гостей запрещён: войдите в открытом окне и запустите скрипт снова.');
        }
        await cdp.send('Browser.close').catch(() => {});
        cdp.close();
        return 0;
      }
      process.stdout.write(`\r    cf_clearance ещё не прошёл (HTTP ${check.status})...          `);
    }
    await sleep(3000);
  }

  if (best && best.length) {
    const payload = {
      cookie: buildCookieHeader(best),
      userAgent,
      updatedAt: new Date().toISOString(),
      source: `cdp:${browser.name}`,
      partial: true,
    };
    writeFileSync(COOKIE_FILE, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`\n[!] Таймаут: сохранил что смог (${describe(best)}), но проверка не прошла.`);
  } else {
    console.log('\n[!] Cookies RuTracker не найдены — Cloudflare так и не пропустил.');
  }
  cdp.close();
  return 1;
}

main().then(
  (code) => {
    // Не зовём process.exit(): сначала даём WebSocket/сокетам закрыться сами.
    setTimeout(() => process.exit(code), 300);
  },
  (error) => {
    console.error(`[x] ${error.message}`);
    setTimeout(() => process.exit(1), 300);
  },
);
