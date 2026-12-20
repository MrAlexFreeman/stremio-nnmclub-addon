import { createNnmProvider } from './nnm.mjs';
import { createRutrackerProvider } from './rutracker.mjs';

/** Собирает включённые провайдеры из конфигурации. */
export function createProviders(config) {
  return [createNnmProvider(config), createRutrackerProvider(config)].filter((provider) => provider.enabled);
}
