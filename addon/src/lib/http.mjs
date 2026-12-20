export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class HttpError extends Error {
  constructor(status, url, cause) {
    super(`HTTP ${status} for ${url}${cause ? `: ${cause}` : ''}`);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.cause = cause;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isRetryableStatus(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

/**
 * GET с таймаутом и повторами. Возвращает сырой Buffer + метаданные ответа.
 * Повторяем только сетевые ошибки и 429/5xx — 4xx бессмысленно дёргать заново.
 */
export async function fetchBuffer(url, options = {}) {
  const {
    timeoutMs = 15000,
    headers = {},
    retries = 2,
    retryDelayMs = 500,
    fetchImpl = globalThis.fetch,
  } = options;

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'user-agent': DEFAULT_UA,
          'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8',
          ...headers,
        },
      });
      const buf = Buffer.from(await response.arrayBuffer());
      if (isRetryableStatus(response.status) && attempt < retries) {
        lastError = new HttpError(response.status, url);
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }
      return { status: response.status, headers: response.headers, buf, url: response.url || url };
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(retryDelayMs * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new HttpError(0, url, lastError && lastError.message);
}

export async function fetchJson(url, options = {}) {
  const response = await fetchBuffer(url, options);
  if (response.status < 200 || response.status >= 300) {
    throw new HttpError(response.status, url);
  }
  try {
    return JSON.parse(response.buf.toString('utf8'));
  } catch (error) {
    throw new HttpError(response.status, url, `invalid json: ${error.message}`);
  }
}
