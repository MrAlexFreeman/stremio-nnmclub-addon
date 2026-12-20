const RESOLUTIONS = [
  ['4320p', 4320],
  ['2160p', 2160],
  ['1440p', 1440],
  ['1080p', 1080],
  ['1080i', 1080],
  ['720p', 720],
  ['576p', 576],
  ['480p', 480],
  ['360p', 360],
];

const SOURCES = [
  ['BDRemux', 'BDRemux'],
  ['BDRip', 'BDRip'],
  ['Blu-Ray', 'BluRay'],
  ['BluRay', 'BluRay'],
  ['WEB-DL', 'WEB-DL'],
  ['WEBRip', 'WEBRip'],
  ['WEB-DLRip', 'WEB-DL'],
  ['HDTVRip', 'HDTVRip'],
  ['HDTV', 'HDTV'],
  ['DVDRip', 'DVDRip'],
  ['HDRip', 'HDRip'],
  ['SATRip', 'SATRip'],
  ['DVB', 'DVB'],
  ['TS', 'TS'],
  ['CAMRip', 'CAM'],
];

const CODECS = [
  ['H\\.265', 'HEVC'],
  ['HEVC', 'HEVC'],
  ['x265', 'HEVC'],
  ['H\\.264', 'H.264'],
  ['H264', 'H.264'],
  ['x264', 'H.264'],
  ['AV1', 'AV1'],
  ['VP9', 'VP9'],
];

/** Разбирает качество из заголовка раздачи: разрешение, источник, кодек, HDR. */
export function parseQuality(title) {
  const text = String(title || '');
  const upper = text.toUpperCase();

  let height = 0;
  let resolution = '';
  for (const [label, value] of RESOLUTIONS) {
    if (upper.includes(label.toUpperCase())) {
      resolution = label;
      height = value;
      break;
    }
  }
  if (!height && /4K|UHD/i.test(text)) {
    resolution = '2160p';
    height = 2160;
  }
  if (!height && /FullHD/i.test(text)) {
    resolution = '1080p';
    height = 1080;
  }

  let source = '';
  for (const [pattern, label] of SOURCES) {
    if (new RegExp(`(^|[^A-Za-z])${pattern}([^A-Za-z]|$)`, 'i').test(text)) {
      source = label;
      break;
    }
  }

  let codec = '';
  for (const [pattern, label] of CODECS) {
    if (new RegExp(pattern, 'i').test(text)) {
      codec = label;
      break;
    }
  }

  const hdr = /Dolby\s*Vision|\bDV\b.*(?:HDR|8\.1)/i.test(text)
    ? 'DV'
    : /HDR10\+/i.test(text)
      ? 'HDR10+'
      : /HDR10/i.test(text)
        ? 'HDR10'
        : /\bHDR\b/i.test(text)
          ? 'HDR'
          : '';

  return { resolution, height, source, codec, hdr, label: qualityLabel({ resolution, source, codec, hdr }) };
}

function qualityLabel({ resolution, source, codec, hdr }) {
  return [resolution, source, codec, hdr].filter(Boolean).join(' ').trim();
}

/** Компактная метка для имени источника в списке Stremio (≤ 26 символов). */
export function shortQualityLabel(quality) {
  const label = quality.label || '';
  return label.length > 26 ? label.slice(0, 26).trim() : label;
}
