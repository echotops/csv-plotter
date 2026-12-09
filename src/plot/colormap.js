// The colormaps (for the colored scatter, the 2D histogram and the spectrogram) and the correlation heatmap's
// red-blue scale. Each is a list of [position 0-1, color] stops.
const even = (colors) => colors.map((c, i) => [i / (colors.length - 1), c])

export const SCALE_STOPS = {
  Viridis: even([
    '#440154', '#482878', '#3e4a89', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725',
  ]),
  Cividis: even([
    '#00204d', '#00336f', '#39486b', '#575c6e', '#707173', '#8a8779', '#a69d75', '#c4b56c', '#e4cf5b', '#ffea46',
  ]),
  RdBu: [
    [0, '#050aac'], [0.35, '#6a89f7'], [0.5, '#bebebe'], [0.6, '#dcaa84'], [0.7, '#e6915a'], [1, '#b20a1c'],
  ],
  Jet: [
    [0, '#000083'], [0.125, '#003caa'], [0.375, '#05ffff'], [0.625, '#ffff00'], [0.875, '#fa0000'], [1, '#800000'],
  ],
  Plasma: even([
    '#0d0887',
    '#46039f',
    '#7201a8',
    '#9c179e',
    '#bd3786',
    '#d8576b',
    '#ed7953',
    '#fb9f3a',
    '#fdca26',
    '#f0f921',
  ]),
  Inferno: even([
    '#000004',
    '#1b0c41',
    '#4a0c6b',
    '#781c6d',
    '#a52c60',
    '#cf4446',
    '#ed6925',
    '#fb9b06',
    '#f7d13d',
    '#fcffa4',
  ]),
  Magma: even([
    '#000004',
    '#180f3d',
    '#440f76',
    '#721f81',
    '#9e2f7f',
    '#cd4071',
    '#f1605d',
    '#fd9567',
    '#fec98d',
    '#fcfdbf',
  ]),
  // cmocean's "deep" (GLMakie's :deep), sampled every 16 of its 256 rows: pale yellow-green through teal to dark purple
  Deep: [
    [0, '#fdfecc'],
    [16 / 255, '#ddf2ba'],
    [32 / 255, '#bbe6ac'],
    [48 / 255, '#98daa4'],
    [64 / 255, '#78cea3'],
    [80 / 255, '#62bfa4'],
    [96 / 255, '#55aea3'],
    [112 / 255, '#4e9ea1'],
    [128 / 255, '#488e9e'],
    [144 / 255, '#437e9a'],
    [160 / 255, '#3f6e97'],
    [176 / 255, '#3e5e93'],
    [192 / 255, '#404c8b'],
    [208 / 255, '#413d75'],
    [224 / 255, '#3b315a'],
    [240 / 255, '#322541'],
    [1, '#281a2c'],
  ],
  Turbo: even([
    '#30123b',
    '#4662d7',
    '#36aaf9',
    '#1ae4b6',
    '#72fe5e',
    '#c7ef34',
    '#faba39',
    '#f66b19',
    '#ca2a04',
    '#7a0403',
  ]),
  Spectral: even([
    '#9e0142',
    '#d53e4f',
    '#f46d43',
    '#fdae61',
    '#fee08b',
    '#e6f598',
    '#abdda4',
    '#66c2a5',
    '#3288bd',
    '#5e4fa2',
  ]),
}

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

/** `spec` is a scale name or a ready list of stops; anything unknown falls back to Viridis. */
export function scaleStops(spec) {
  return Array.isArray(spec) ? spec : (SCALE_STOPS[spec] ?? SCALE_STOPS.Viridis)
}

/** The same colors running the other way: what was at the low end is now at the high end. */
export const reverseStops = (spec) => scaleStops(spec).map(([p, c]) => [1 - p, c]).reverse()

/** The color at position t (0-1) of a scale, as an "rgb(r, g, b)" string. */
export function sampleScale(spec, t) {
  const stops = scaleStops(spec)
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0))
  let k = 1
  while (k < stops.length - 1 && stops[k][0] < x) k++
  const [p0, c0] = stops[k - 1]
  const [p1, c1] = stops[k]
  const f = p1 > p0 ? Math.min(1, Math.max(0, (x - p0) / (p1 - p0))) : 0
  const a = rgb(c0)
  const b = rgb(c1)
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(', ')})`
}

/** `n` evenly spaced colors, for painting many points quickly from a lookup table. */
export const scaleTable = (spec, n = 64) => Array.from({ length: n }, (_, i) => sampleScale(spec, i / (n - 1)))
