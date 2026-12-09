import { describe, expect, it } from 'vitest'
import { chartFromFigure } from '../plot/chart'
import { appliesTo, OPTION_KINDS } from './applies'
import { parseCsv } from './csv'
import { buildFigure } from './plots'
import { CUSTOM, DEFAULT_OPTS, KINDS, NONE } from './types'

const rows = ['t,a,b']
for (let i = 0; i < 3000; i++) {
  const t = (i + 1) / 1000
  rows.push(`${t},${10 + Math.sin(2 * Math.PI * 50 * t) * 3 + ((i * 7919) % 13) / 13},${20 + t * t + ((i * 31) % 7)}`)
}
const table = parseCsv(rows.join('\n'), 'x.csv')

const base = { ...DEFAULT_OPTS, x: 't', traces: [{ col: 'a', side: 'L' }, { col: 'b', side: 'L' }], fftSeg: 256 }

// the chart as comparable text: what would be drawn, leaving out bookkeeping
function drawn(opts) {
  const chart = chartFromFigure(buildFigure(table, opts))
  return JSON.stringify(chart, (key, v) => {
    if (key === 'revision' || key === 'sound') return undefined
    return ArrayBuffer.isView(v) ? Array.from(v) : v
  })
}

// for each setting: the options it needs to be tried against, and a different value
const TRIALS = {
  titleSize: [{}, { titleSize: 24 }],
  labelSize: [{}, { labelSize: 20 }],
  xlabel: [{}, { xlabel: 'zzz' }],
  ylabel: [{}, { ylabel: 'zzz' }],
  lw: [{}, { lw: 7 }],
  ms: [{}, { ms: 19 }],
  alpha: [{}, { alpha: 0.2 }],
  bins: [{}, { bins: 7 }],
  legend: [{}, { legend: false }],
  logx: [{}, { logx: true }],
  logy: [{}, { logy: true }],
  density: [{}, { density: true }],
  xlim: [{}, { xlim: ['0.5', '1.5'] }],
  ylim: [{}, { ylim: ['9', '11'] }],
  cmap: [{ colorBy: 'b' }, { cmap: 'Magma' }],
  filter: [{}, { filter: 'Moving average', fp1: 31 }],
  showRaw: [{ filter: 'Moving average', fp1: 31 }, { showRaw: false }],
  norm: [{}, { norm: 'Z-score' }],
  spectral: [{}, { fftScale: 'Power' }],
  welch: [{}, { fftWelch: true }],
  maxPts: [{}, { maxPts: 500 }],
}

describe('the table of which settings apply to which plots', () => {
  for (const [key, [setup, change]] of Object.entries(TRIALS)) {
    it(`${key}: changes exactly the listed plot types`, () => {
      const affected = KINDS.filter((kind) => {
        const opts = { ...base, kind, ...setup }
        return drawn(opts) !== drawn({ ...opts, ...change })
      })
      expect(affected.sort()).toEqual([...OPTION_KINDS[key]].sort())
    })
  }

  it('has a trial for every setting that can be observed in the chart', () => {
    // the title applies everywhere; the grid is checked by eye, as heatmap cells merely hide it
    expect(Object.keys(OPTION_KINDS).filter((k) => !TRIALS[k]).sort()).toEqual(['grid', 'title'])
  })

  it('drops the legend for a scatter that has a color bar instead', () => {
    expect(appliesTo('legend', { kind: 'Scatter', colorBy: NONE })).toBe(true)
    expect(appliesTo('legend', { kind: 'Scatter', colorBy: 'b' })).toBe(false)
    expect(appliesTo('legend', { kind: 'Scatter', colorBy: CUSTOM })).toBe(false)
    expect(appliesTo('legend', { kind: 'Line', colorBy: 'b' })).toBe(true)
  })
})
