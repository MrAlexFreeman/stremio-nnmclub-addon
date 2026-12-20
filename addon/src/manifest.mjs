export function createManifest({ nnmEnabled = true, rutrackerEnabled = true } = {}) {
  const trackers = [nnmEnabled && 'NNM-Club', rutrackerEnabled && 'RuTracker'].filter(Boolean).join(' + ');
  return {
    id: 'org.stremio.local.nnm-rutracker',
    version: '1.0.0',
    name: 'NNM + RuTracker',
    description: `Торрент-раздачи ${trackers} прямо в Stremio. Локальный аддон: поиск по названию тайтла, раздача играется встроенным торрент-движком Stremio.`,
    logo: 'https://nnmstatic.win/forum/images/logos/seasons/logo-2021-4seasons2.png',
    resources: ['stream'],
    types: ['movie', 'series'],
    idPrefixes: ['tt'],
    catalogs: [],
    behaviorHints: { adult: false },
  };
}
