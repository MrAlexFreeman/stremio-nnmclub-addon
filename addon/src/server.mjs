import http from 'node:http';
import { createManifest } from './manifest.mjs';
import { createProviders } from './providers/index.mjs';
import { buildStreams } from './streams.mjs';
import { createTtlCache } from './lib/cache.mjs';

const STREAM_CACHE_TTL_MS = 60 * 1000;

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function notFound(res) {
  sendJson(res, 404, { err: 'not found' });
}

export function createAddonServer(config, { providers = createProviders(config), log = () => {} } = {}) {
  const manifest = createManifest({
    nnmEnabled: config.nnm.enabled,
    rutrackerEnabled: config.rutracker.enabled,
  });
  const streamCache = createTtlCache({ ttlMs: STREAM_CACHE_TTL_MS, max: 300 });

  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, OPTIONS',
        'access-control-allow-headers': 'content-type',
      });
      res.end();
      return;
    }

    if (req.method !== 'GET') {
      notFound(res);
      return;
    }

    try {
      if (url.pathname === '/manifest.json') {
        sendJson(res, 200, manifest);
        return;
      }
      if (url.pathname === '/health' || url.pathname === '/') {
        sendJson(res, 200, {
          status: 'ok',
          addon: manifest.name,
          version: manifest.version,
          providers: providers.map((provider) => ({ id: provider.id, enabled: provider.enabled })),
        });
        return;
      }

      const streamMatch = /^\/stream\/(movie|series)\/(.+)\.json$/.exec(url.pathname);
      if (streamMatch) {
        const type = streamMatch[1];
        const id = decodeURIComponent(streamMatch[2]);
        const cacheKey = `${type}:${id}`;
        let cached = streamCache.get(cacheKey);
        if (!cached) {
          cached = await buildStreams({ type, id }, { providers, maxResults: config.maxResults });
          streamCache.set(cacheKey, cached);
        }
        sendJson(res, 200, cached);
        log(`${type}/${id} -> ${cached.streams.length} streams (${Date.now() - startedAt} ms)`);
        return;
      }

      notFound(res);
    } catch (error) {
      log(`error ${url.pathname}: ${error.message}`);
      sendJson(res, 500, { err: error.message });
    }
  });

  return { server, manifest };
}
