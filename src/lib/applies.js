import { KINDS, NONE, SPECTRAL_KINDS } from './types'

// Which plot types each Style / Process setting actually does something to. The panels show only the settings the
// current plot uses (and say where the others are used), and the plot bar's chips follow it too.
// applies.test.js checks this table against what buildFigure() really does.

const LINES = ['Line', 'Line + markers', 'Step', 'Area']
const XY = [...LINES, 'Scatter']
const except = (...skip) => KINDS.filter((k) => !skip.includes(k))

export const OPTION_KINDS = {
  title: KINDS,
  titleSize: KINDS,
  labelSize: KINDS, // also the color bar's title and the scatter matrix's column names
  xlabel: except('Correlation heatmap', 'Scatter matrix'),
  ylabel: except('Correlation heatmap', 'Scatter matrix'),
  lw: [...LINES, 'ECDF', 'Spectrum'],
  ms: ['Scatter', 'Line + markers', 'Scatter matrix'],
  alpha: [...XY, 'Bar', 'Histogram', 'ECDF', 'Scatter matrix', 'Spectrum'],
  bins: ['Histogram', '2D histogram'],
  grid: except('Correlation heatmap', 'Spectrogram'), // their cells cover the whole plot
  legend: [...XY, 'Bar', 'Histogram', 'ECDF', 'Spectrum'],
  logx: [...XY, 'Histogram', 'ECDF', 'Spectrum'],
  logy: [...XY, 'Bar', 'Histogram', 'Box', 'Violin', 'ECDF', 'Spectrum'],
  density: ['Histogram'],
  xlim: [...XY, 'Bar', 'Histogram', 'ECDF', '2D histogram', 'Spectrum', 'Spectrogram'],
  ylim: except('Correlation heatmap', 'Scatter matrix'),
  cmap: ['Scatter', '2D histogram', 'Spectrogram'],
  filter: [...LINES, ...SPECTRAL_KINDS],
  showRaw: LINES,
  norm: except('2D histogram', 'Correlation heatmap', 'Scatter matrix'),
  spectral: SPECTRAL_KINDS,
  welch: ['Spectrum'],
  maxPts: [...XY, 'ECDF', 'Spectrum'],
}

/** Whether a setting does anything to the plot as it is set up now. */
export function appliesTo(key, opts) {
  // a scatter colored by a column shows a color bar instead of a legend
  if (key === 'legend' && opts.kind === 'Scatter' && opts.colorBy !== NONE) return false
  return OPTION_KINDS[key].includes(opts.kind)
}
