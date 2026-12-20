import { loadConfig, readCookieFile } from '../src/config.mjs';
import { createAddonServer } from '../src/server.mjs';

const config = loadConfig();
const log = (line) => {
  const stamp = new Date().toISOString().slice(11, 19);
  console.log(`[${stamp}] ${line}`);
};

const { server, manifest } = createAddonServer(config, { log });

server.listen(config.port, config.host, () => {
  const base = `http://${config.host}:${config.port}`;
  const rutrackerCookie = config.rutracker.cookie || readCookieFile(config.rutracker.cookieFile).cookie;
  const rutrackerState = rutrackerCookie ? 'RuTracker (cookies есть)' : 'RuTracker (нет cookies — только NNM)';
  const proxyState = config.proxy ? `через прокси ${config.proxy}` : 'напрямую (прокси не задан)';
  console.log('');
  console.log(`  ${manifest.name} — локальный аддон Stremio`);
  console.log(`  Manifest:   ${base}/manifest.json`);
  console.log(`  Проверка:   ${base}/stream/movie/tt0133093.json`);
  console.log(`  Провайдеры: ${config.nnm.enabled ? 'NNM ' : ''}${config.rutracker.enabled ? rutrackerState : ''}`.trimEnd());
  console.log(`  Сеть:       ${proxyState}`);
  console.log('');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    log('остановка');
    server.close(() => process.exit(0));
  });
}
