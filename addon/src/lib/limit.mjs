/**
 * Ограничитель частоты: задачи одного хоста выполняются последовательно
 * с минимальным интервалом, чтобы не злить трекеры и не получать бан.
 */
export function createGate({ minIntervalMs = 250 } = {}) {
  let chain = Promise.resolve();
  let lastStartedAt = 0;

  return function run(task) {
    const execute = async () => {
      const wait = lastStartedAt + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      lastStartedAt = Date.now();
      return task();
    };
    chain = chain.then(execute, execute);
    return chain;
  };
}

/** Запускает задачи с ограничением параллельности, сохраняя порядок результатов. */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        results[index] = { error };
      }
    }
  });
  await Promise.all(runners);
  return results;
}
