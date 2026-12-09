import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'
import { decimateIdx, describe as describeTable, normalize } from './data'
import { buildFigure, pairCorr } from './plots'
import { colorwayFor } from '../plot/theme'
import { chartFromFigure } from '../plot/chart'
import { CUSTOM, DEFAULT_OPTS, INDEX, KINDS, NONE } from './types'

function hotfire(n = 6000) {
  const rows = ['time_s,chamber_psi,tank_psi,thrust_N,temp_C,phase,stamp']
  for (let i = 0; i < n; i++) {
    const t = i / 1000
    const ch = 400 * (1 - Math.exp(-t / 0.15)) * (t < 5.5 ? 1 : 0.04) + 15 + Math.sin(i * 12.9898) * 3
    const phase = t < 0.2 ? 'ignition' : t < 5.5 ? 'burn' : 'shutdown'
    const d = new Date(Date.UTC(2026, 9, 3, 14, 0, 0) + i * 1000).toISOString().replace('T', ' ').slice(0, 19)
    rows.push(
      [
        t.toFixed(3),
        ch.toFixed(3),
        (900 - 55 * t).toFixed(3),
        (ch * 8.7).toFixed(2),
        i >= 500 && i < 520 ? '' : (25 + 3 * t).toFixed(3),
        phase,
        d,
      ].join(','),
    )
  }
  return parseCsv(rows.join('\n'), 'hotfire.csv')
}

const table = hotfire()
const opts = (o) => ({ ...DEFAULT_OPTS, ...o })
const COLORWAY = colorwayFor(DEFAULT_OPTS.theme)
const tr = (col, side = 'L') => ({ col, side })

describe('buildFigure: every plot type', () => {
  const cases = {
    Line: { x: 'time_s', traces: [tr('chamber_psi')] },
    Scatter: { x: 'time_s', traces: [tr('thrust_N')], colorBy: 'tank_psi' },
    'Line + markers': { x: 'time_s', traces: [tr('temp_C')], maxPts: 300 },
    Step: { x: 'time_s', traces: [tr('tank_psi')] },
    Area: { x: 'time_s', traces: [tr('chamber_psi'), tr('thrust_N')] },
    Bar: { x: 'phase', traces: [tr('chamber_psi')] },
    Histogram: { traces: [tr('chamber_psi'), tr('thrust_N')], density: true },
    Box: { traces: [tr('chamber_psi'), tr('tank_psi'), tr('thrust_N')] },
    Violin: { traces: [tr('chamber_psi'), tr('temp_C')] },
    ECDF: { traces: [tr('chamber_psi'), tr('thrust_N')] },
    '2D histogram': { x: 'chamber_psi', traces: [tr('thrust_N')], bins: 25 },
    'Correlation heatmap': { traces: [tr(NONE)] },
    'Scatter matrix': { traces: [tr(NONE)] },
    Spectrum: { x: 'time_s', traces: [tr('chamber_psi'), tr('tank_psi')] },
    Spectrogram: { x: 'time_s', traces: [tr('chamber_psi')], fftSeg: 256 },
  }
  for (const kind of KINDS) {
    it(`${kind} produces data and no message`, () => {
      const fig = buildFigure(table, opts({ kind, ...cases[kind] }))
      expect(fig.message).toBeUndefined()
      expect(fig.data.length).toBeGreaterThan(0)
    })
  }
})

describe('buildFigure: traces and axes', () => {
  it('uses a right axis only when both sides are present', () => {
    const both = buildFigure(table, opts({ x: 'time_s', traces: [tr('chamber_psi'), tr('thrust_N', 'R')] }))
    expect(both.layout.yaxis2).toBeDefined()
    expect(both.data.map((d) => d.yaxis)).toEqual(['y', 'y2'])
    const onlyRight = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('chamber_psi', 'R'), tr('tank_psi', 'R')] }),
    )
    expect(onlyRight.layout.yaxis2).toBeUndefined()
    expect(onlyRight.data.every((d) => d.yaxis === 'y')).toBe(true)
  })
  it('keeps a trace color tied to its slot, even with a blank row before it', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('chamber_psi'), tr(NONE), tr('tank_psi')] }),
    )
    const colors = fig.data.map((d) => d.line.color)
    expect(colors).toEqual([COLORWAY[0], COLORWAY[2]])
  })
  it('shows messages instead of throwing for empty/invalid setups', () => {
    expect(buildFigure(null, opts({})).message).toMatch(/Choose a CSV/)
    expect(buildFigure(table, opts({ traces: [tr(NONE), tr(NONE, 'R')] })).message).toMatch(/Add a trace/)
    expect(buildFigure(table, opts({ x: 'time_s', traces: [tr('phase')] })).message).toMatch(/Add a trace/)
    expect(
      buildFigure(table, opts({ kind: '2D histogram', x: 'phase', traces: [tr('chamber_psi')] })).message,
    ).toMatch(/numeric X/)
    expect(
      buildFigure(table, opts({ kind: 'Correlation heatmap', traces: [tr('chamber_psi')] })).message,
    ).toMatch(/at least two/)
  })
  it('notes skipped non-numeric traces but still plots the rest', () => {
    const fig = buildFigure(table, opts({ x: 'time_s', traces: [tr('phase'), tr('chamber_psi')] }))
    expect(fig.notes.join()).toMatch(/skipped non-numeric: phase/)
    expect(fig.data.length).toBe(1)
  })
  it('date x uses a date axis; text x uses a category axis', () => {
    expect(buildFigure(table, opts({ x: 'stamp', traces: [tr('chamber_psi')] })).layout.xaxis.type).toBe(
      'date',
    )
    expect(buildFigure(table, opts({ x: 'phase', traces: [tr('chamber_psi')] })).layout.xaxis.type).toBe(
      'category',
    )
  })
  it('keeps dates as UTC milliseconds so the axis matches the file in any timezone', () => {
    const fig = buildFigure(table, opts({ x: 'stamp', traces: [tr('chamber_psi')] }))
    const x = fig.data[0].x
    expect(x[0]).toBe(Date.UTC(2026, 9, 3, 14, 0, 0))
    expect(x[90]).toBe(Date.UTC(2026, 9, 3, 14, 1, 30))
  })
  it('applies log scales and axis limits (log limits become log10 ranges)', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('chamber_psi')], logy: true, ylim: ['10', '1000'], xlim: ['1', '3'] }),
    )
    expect(fig.layout.yaxis.type).toBe('log')
    expect(fig.layout.yaxis.range).toEqual([1, 3])
    expect(fig.layout.xaxis.range).toEqual([1, 3])
  })
  it('ignores garbage limits', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('chamber_psi')], xlim: ['abc', 'nan'], ylim: ['', '1e999'] }),
    )
    expect(fig.layout.xaxis.range).toBeUndefined()
    expect(fig.layout.yaxis.range).toBeUndefined()
  })
  it('the scatter-with-colorbar plot hides the legend', () => {
    const fig = buildFigure(
      table,
      opts({ kind: 'Scatter', x: 'time_s', traces: [tr('thrust_N')], colorBy: 'tank_psi' }),
    )
    expect(fig.layout.showlegend).toBe(false)
  })
})

describe('buildFigure: filters and decimation', () => {
  it('adds a faint raw trace under a filtered line, and can hide it', () => {
    const on = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('thrust_N')], filter: 'Median', fp1: 21, showRaw: true }),
    )
    expect(on.data.length).toBe(2)
    const off = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('thrust_N')], filter: 'Median', fp1: 21, showRaw: false }),
    )
    expect(off.data.length).toBe(1)
  })
  it('reports Butterworth sample rate and skips an impossible cutoff with a reason', () => {
    const ok = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('thrust_N')], filter: 'Low-pass (Butterworth)', fp1: 20, fp2: 4 }),
    )
    expect(ok.notes.join()).toMatch(/fs ~ 1000 Hz/)
    const bad = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('thrust_N')], filter: 'Low-pass (Butterworth)', fp1: 900, fp2: 4 }),
    )
    expect(bad.notes.join()).toMatch(/filter skipped \(cutoff must be between 0 and 500/)
    expect(bad.data.length).toBe(1)
  })
  it('does not filter plots that are not line-style', () => {
    const fig = buildFigure(
      table,
      opts({ kind: 'Scatter', x: 'time_s', traces: [tr('thrust_N')], filter: 'Median', fp1: 21 }),
    )
    expect(fig.data.length).toBe(1)
  })
  it('downsamples long series to maxPts', () => {
    const big = hotfire(50000)
    const fig = buildFigure(big, opts({ x: 'time_s', traces: [tr('thrust_N')], maxPts: 2000 }))
    expect(fig.data[0].x.length).toBeLessThanOrEqual(2000)
    expect(fig.notes.join()).toMatch(/downsampled 50,000 -> /)
  })
  it('min/max decimation keeps a lone spike', () => {
    const y = new Float64Array(100000).fill(1)
    y[54321] = 99
    const idx = decimateIdx(y.length, 1000, y)
    expect(idx.length).toBeLessThanOrEqual(1000)
    expect(Array.from(idx).some((i) => y[i] === 99)).toBe(true)
    expect(Array.from(idx)).toEqual(Array.from(idx).sort((a, b) => a - b))
  })
})

describe('numerics', () => {
  it('pairCorr matches known values and is symmetric', () => {
    const a = Float64Array.from([1, 2, 3, 4, 5])
    const b = Float64Array.from([2, 4, 6, 8, 10])
    const c = Float64Array.from([5, 4, 3, 2, 1])
    const flat = Float64Array.from([3, 3, 3, 3, 3])
    const m = pairCorr([a, b, c, flat])
    expect(m[0][1]).toBeCloseTo(1, 12)
    expect(m[0][2]).toBeCloseTo(-1, 12)
    expect(m[1][0]).toBeCloseTo(1, 12)
    expect(m[0][3]).toBeNull()
  })
  it('normalize modes', () => {
    const y = Float64Array.from([2, 4, 6])
    expect(Array.from(normalize(y, 'Min-max (0-1)'))).toEqual([0, 0.5, 1])
    expect(Array.from(normalize(y, 'Subtract first value'))).toEqual([0, 2, 4])
    expect(Array.from(normalize(y, 'Divide by first value'))).toEqual([1, 2, 3])
    const z = normalize(y, 'Z-score')
    expect(z[0]).toBeCloseTo(-1.2247, 3)
    expect(Array.from(normalize(Float64Array.from([5, 5]), 'Z-score'))).toEqual([0, 0])
  })
  it('describe() gives sensible column stats', () => {
    const rows = describeTable(table)
    const psi = rows.find((r) => r.column === 'temp_C')
    expect(psi.type).toBe('number')
    expect(psi.missing).toBe(20)
    expect(rows.find((r) => r.column === 'phase').unique).toBe('3')
    expect(rows.find((r) => r.column === 'stamp').type).toBe('datetime')
  })
})

describe('custom formulas', () => {
  const f = (expr, side = 'L', color = '') => ({ col: CUSTOM, side, expr, color })

  it('plots a formula of columns, named after its own text', () => {
    const fig = buildFigure(table, opts({ x: 'time_s', traces: [f('tank_psi - chamber_psi')] }))
    expect(fig.message).toBeUndefined()
    expect(fig.data[0].name).toBe('tank_psi - chamber_psi')
    expect(fig.layout.yaxis.title.text).toBe('tank_psi - chamber_psi')
    const y = fig.data[0].y
    const ch = table.cols.chamber_psi.values
    const tk = table.cols.tank_psi.values
    expect(y[100]).toBeCloseTo(tk[100] - ch[100], 9)
    expect(y[5999]).toBeCloseTo(tk[5999] - ch[5999], 9)
  })

  it('mixes ordinary and formula traces, keeping slot colors and axes', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('chamber_psi'), f('thrust_N / 1000', 'R')] }),
    )
    expect(fig.data.map((d) => d.yaxis)).toEqual(['y', 'y2'])
    expect(fig.data.map((d) => d.line.color)).toEqual([COLORWAY[0], COLORWAY[1]])
    expect(fig.layout.yaxis2.title.text).toBe('thrust_N / 1000')
  })

  it('uses a formula as the X axis (e.g. milliseconds -> seconds)', () => {
    const fig = buildFigure(
      table,
      opts({ x: CUSTOM, xExpr: 'time_s * 1000 * 1e-3 + 10', traces: [tr('chamber_psi')] }),
    )
    expect(fig.message).toBeUndefined()
    expect(fig.data[0].x[0]).toBeCloseTo(10, 12)
    expect(fig.data[0].x[1000]).toBeCloseTo(11, 9)
    expect(fig.layout.xaxis.title.text).toBe('time_s * 1000 * 1e-3 + 10')
  })

  it('formula X and formula Y together', () => {
    const fig = buildFigure(
      table,
      opts({ x: CUSTOM, xExpr: 'index / 1000', traces: [f('sin(2 * pi * index / 1000)')] }),
    )
    expect(fig.data[0].x[250]).toBeCloseTo(0.25, 12)
    expect(fig.data[0].y[250]).toBeCloseTo(1, 9)
  })

  it('a broken formula becomes a note and drops only that trace', () => {
    const fig = buildFigure(table, opts({ x: 'time_s', traces: [tr('chamber_psi'), f('nope + 1')] }))
    expect(fig.data.length).toBe(1)
    expect(fig.notes.join()).toMatch(/Trace formula: Unknown column 'nope'/)
  })

  it('says why when a formula was the only thing to plot', () => {
    const fig = buildFigure(table, opts({ x: 'time_s', traces: [f('nope + 1')] }))
    expect(fig.message).toMatch(/Trace formula: Unknown column 'nope'/)
  })

  it('a broken X formula falls back to the row index', () => {
    const fig = buildFigure(table, opts({ x: CUSTOM, xExpr: 'sin(', traces: [tr('chamber_psi')] }))
    expect(fig.data[0].x[3]).toBe(3)
    expect(fig.notes.join()).toMatch(/X formula/)
  })

  it('a blank formula is quietly ignored', () => {
    const fig = buildFigure(table, opts({ x: 'time_s', traces: [tr('chamber_psi'), f('   ')] }))
    expect(fig.data.length).toBe(1)
    expect(fig.notes.join()).not.toMatch(/formula/)
  })

  it('formulas flow through filters, other plot kinds and text-column errors', () => {
    const filtered = buildFigure(
      table,
      opts({ x: 'time_s', traces: [f('thrust_N * 2')], filter: 'Median', fp1: 21 }),
    )
    expect(filtered.data.length).toBe(2) // faint raw + filtered
    const hist = buildFigure(table, opts({ kind: 'Histogram', traces: [f('chamber_psi - 15')] }))
    expect(hist.data.length).toBe(1)
    const bad = buildFigure(table, opts({ x: 'time_s', traces: [f('phase * 2')] }))
    expect(bad.notes.join()).toMatch(/Column 'phase' is text/)
  })

  it('does not mutate the loaded table', () => {
    const names = [...table.names]
    buildFigure(table, opts({ x: CUSTOM, xExpr: 'index', traces: [f('chamber_psi * 3')] }))
    expect(table.names).toEqual(names)
  })
})

describe('trace colors', () => {
  const colored = (color) => ({ col: 'chamber_psi', side: 'L', expr: '', color })

  it('uses the user color for lines, scatter markers, bars, histograms, box and ECDF', () => {
    const base = { x: 'time_s', traces: [colored('#112233')] }
    expect(buildFigure(table, opts({ ...base })).data[0].line.color).toBe('#112233')
    expect(buildFigure(table, opts({ ...base, kind: 'Scatter' })).data[0].marker.color).toBe('#112233')
    expect(buildFigure(table, opts({ ...base, kind: 'Bar', x: 'phase' })).data[0].marker.color).toBe(
      '#112233',
    )
    expect(buildFigure(table, opts({ ...base, kind: 'Histogram' })).data[0].marker.color).toBe('#112233')
    expect(buildFigure(table, opts({ ...base, kind: 'Box' })).data[0].line.color).toBe('#112233')
    expect(buildFigure(table, opts({ ...base, kind: 'ECDF' })).data[0].line.color).toBe('#112233')
    expect(
      buildFigure(
        table,
        opts({ ...base, kind: 'Scatter matrix', traces: [colored('#112233'), tr('tank_psi')] }),
      ).data[0].marker.color,
    ).toBe('#112233')
  })

  it('applies to the faint raw trace and area fill too', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [colored('#ff0000')], filter: 'Median', fp1: 9 }),
    )
    expect(fig.data.map((d) => d.line.color)).toEqual(['#ff0000', '#ff0000'])
    const area = buildFigure(table, opts({ kind: 'Area', x: 'time_s', traces: [colored('#ff0000')] }))
    expect(area.data[0].fillcolor).toMatch(/^rgba\(255, 0, 0,/)
  })

  it('falls back to the palette slot when the color is blank or invalid', () => {
    expect(buildFigure(table, opts({ x: 'time_s', traces: [colored('')] })).data[0].line.color).toBe(
      COLORWAY[0],
    )
    expect(
      buildFigure(table, opts({ x: 'time_s', traces: [colored('not a color')] })).data[0].line.color,
    ).toBe(COLORWAY[0])
  })

  it('each trace keeps its own color independently', () => {
    const fig = buildFigure(
      table,
      opts({
        x: 'time_s',
        traces: [
          colored('#112233'),
          { col: 'tank_psi', side: 'L', expr: '', color: '' },
          colored('rgb(200, 100, 50)'),
        ],
      }),
    )
    expect(fig.data.map((d) => d.line.color)).toEqual(['#112233', COLORWAY[1], '#c86432'])
  })

  it('changing a color does not reset the zoom, but changing a formula does', () => {
    const rev = (o) => buildFigure(table, opts({ x: 'time_s', ...o })).layout.uirevision
    const a = rev({ traces: [{ col: 'chamber_psi', side: 'L', expr: '', color: '' }] })
    const b = rev({ traces: [{ col: 'chamber_psi', side: 'L', expr: '', color: '#123456' }] })
    expect(b).toBe(a)
    const f1 = rev({ traces: [{ col: CUSTOM, side: 'L', expr: 'chamber_psi', color: '' }] })
    const f2 = rev({ traces: [{ col: CUSTOM, side: 'L', expr: 'chamber_psi * 2', color: '' }] })
    expect(f2).not.toBe(f1)
  })
})

describe('themes', () => {
  const line = (theme, color = '') =>
    buildFigure(
      table,
      opts({ theme, x: 'time_s', traces: [{ col: 'chamber_psi', side: 'L', expr: '', color }] }),
    )

  it('defaults to dark, matching the sites it is styled after', () => {
    expect(DEFAULT_OPTS.theme).toBe('Dark')
    expect(chartFromFigure(line('Dark')).colors.paper).toBe('#17181e')
  })

  it('light mode swaps the plot chrome and the default trace palette', () => {
    const dark = line('Dark')
    const light = line('Light')
    expect(chartFromFigure(light).colors.paper).toBe('#ffffff')
    expect(chartFromFigure(light).colors.font).not.toBe(chartFromFigure(dark).colors.font)
    expect(light.data[0].line.color).toBe(colorwayFor('Light')[0])
    expect(dark.data[0].line.color).toBe(colorwayFor('Dark')[0])
    expect(light.data[0].line.color).not.toBe(dark.data[0].line.color)
  })

  it('a user-picked color is kept in both themes (the theme only supplies defaults)', () => {
    expect(line('Dark', '#123456').data[0].line.color).toBe('#123456')
    expect(line('Light', '#123456').data[0].line.color).toBe('#123456')
  })

  it('every palette color is a distinct, valid hex', () => {
    for (const theme of ['Dark', 'Light']) {
      const palette = colorwayFor(theme)
      expect(new Set(palette).size).toBe(palette.length)
      palette.forEach((c) => expect(c).toMatch(/^#[0-9a-f]{6}$/))
    }
    expect(colorwayFor('nonsense')).toEqual(colorwayFor('Dark'))
  })
})

describe('many traces', () => {
  const f = (expr) => ({ col: CUSTOM, side: 'L', expr, color: '' })

  it('draws all ten traces with ten distinct palette colors', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: Array.from({ length: 10 }, (_, i) => f(`chamber_psi + ${i}`)) }),
    )
    expect(fig.data.length).toBe(10)
    expect(new Set(fig.data.map((d) => d.line.color)).size).toBe(10)
  })
})

describe('hidden traces', () => {
  const base = { x: 'time_s', traces: [tr('chamber_psi'), tr('tank_psi')] }

  it('are left out of the figure but keep the other traces on their own colors', () => {
    const fig = buildFigure(
      table,
      opts({ ...base, traces: [{ ...tr('chamber_psi'), hidden: true }, tr('tank_psi')] }),
    )
    expect(fig.data).toHaveLength(1)
    expect(fig.data[0].name).toBe('tank_psi')
    expect(fig.data[0].line.color).toBe(COLORWAY[1])
  })

  it('explain themselves when nothing is left to draw', () => {
    const fig = buildFigure(
      table,
      opts({ ...base, traces: base.traces.map((t) => ({ ...t, hidden: true })) }),
    )
    expect(fig.message).toMatch(/hidden/i)
  })

  it('do not change the zoom revision', () => {
    const a = buildFigure(table, opts(base)).layout.uirevision
    const b = buildFigure(
      table,
      opts({ ...base, traces: [{ ...tr('chamber_psi'), hidden: true }, tr('tank_psi')] }),
    ).layout.uirevision
    expect(b).toBe(a)
  })
})

describe('hidden formula traces', () => {
  it('are not evaluated, so a broken formula on a hidden trace stays quiet', () => {
    const fig = buildFigure(
      table,
      opts({
        x: 'time_s',
        traces: [{ col: CUSTOM, expr: 'nope + 1', side: 'L', hidden: true }, tr('tank_psi')],
      }),
    )
    expect(fig.notes.join()).not.toMatch(/formula/)
    expect(fig.data).toHaveLength(1)
  })
})

describe('custom trace names', () => {
  const named = (name) => ({ col: 'chamber_psi', side: 'L', name })

  it('uses the name in the legend instead of the column', () => {
    const fig = buildFigure(table, opts({ x: 'time_s', traces: [named('Chamber pressure'), tr('tank_psi')] }))
    expect(fig.data.map((d) => d.name)).toEqual(['Chamber pressure', 'tank_psi'])
  })

  it('falls back to the column for an empty or blank name', () => {
    for (const name of ['', '   ', undefined]) {
      const fig = buildFigure(table, opts({ x: 'time_s', traces: [named(name)] }))
      expect(fig.data[0].name).toBe('chamber_psi')
    }
  })

  it('keeps the (right) suffix and applies to every plot type that has a legend entry', () => {
    const right = buildFigure(
      table,
      opts({ x: 'time_s', traces: [named('P'), { col: 'tank_psi', side: 'R', name: 'Tank' }] }),
    )
    expect(right.data.map((d) => d.name)).toEqual(['P', 'Tank (right)'])
    for (const kind of ['Bar', 'Histogram', 'Box', 'Violin', 'ECDF']) {
      const fig = buildFigure(table, opts({ kind, x: 'time_s', traces: [named('Renamed')] }))
      expect(fig.data[0].name, kind).toBe('Renamed')
    }
  })

  it('names a formula trace too', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [{ col: CUSTOM, side: 'L', expr: 'chamber_psi * 2', name: 'Doubled' }] }),
    )
    expect(fig.data[0].name).toBe('Doubled')
  })
})

describe('per-trace X columns', () => {
  const own = (col, xcol, extra = {}) => ({ col, side: 'L', xcol, ...extra })

  it('plots a trace against its own X column while the axis keeps the main X', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [tr('chamber_psi'), own('tank_psi', 'thrust_N')] }),
    )
    expect(fig.data).toHaveLength(2)
    expect(fig.data[0].x[100]).toBeCloseTo(table.cols.time_s.values[100], 12)
    expect(fig.data[1].x[100]).toBeCloseTo(table.cols.thrust_N.values[100], 12)
    expect(fig.layout.xaxis.title.text).toBe('time_s')
  })

  it('accepts the row index and a formula as the trace X', () => {
    const idx = buildFigure(table, opts({ x: 'time_s', traces: [own('chamber_psi', INDEX)] }))
    expect(idx.data[0].x[7]).toBe(7)
    const f = buildFigure(
      table,
      opts({ x: 'time_s', traces: [own('chamber_psi', CUSTOM, { xexpr: 'time_s * 10 + 1' })] }),
    )
    expect(f.data[0].x[100]).toBeCloseTo(table.cols.time_s.values[100] * 10 + 1, 9)
    expect(f.layout.xaxis.title.text).toBe('time_s')
  })

  it('falls back to the main X, with a note, for a text column or a broken formula', () => {
    const text = buildFigure(table, opts({ x: 'time_s', traces: [own('chamber_psi', 'phase')] }))
    expect(text.data[0].x[100]).toBeCloseTo(table.cols.time_s.values[100], 12)
    expect(text.notes.join()).toMatch(/X column 'phase' is text/)
    const bad = buildFigure(
      table,
      opts({ x: 'time_s', traces: [own('chamber_psi', CUSTOM, { xexpr: 'nope + 1' })] }),
    )
    expect(bad.data[0].x[100]).toBeCloseTo(table.cols.time_s.values[100], 12)
    expect(bad.notes.join()).toMatch(/Trace X formula: Unknown column 'nope'/)
    const blank = buildFigure(table, opts({ x: 'time_s', traces: [own('chamber_psi', CUSTOM, { xexpr: ' ' })] }))
    expect(blank.notes.join()).not.toMatch(/formula/)
  })

  it('ignores a trace X when the main X is text, and does not change the other plot types', () => {
    const cat = buildFigure(table, opts({ x: 'phase', traces: [own('chamber_psi', 'time_s')] }))
    expect(cat.layout.xaxis.type).toBe('category')
    const hist = buildFigure(table, opts({ kind: 'Histogram', traces: [own('chamber_psi', 'time_s')] }))
    expect(hist.data).toHaveLength(1)
  })

  it('uses the trace X for the filter sample rate, and changing it resets the zoom revision', () => {
    const rev = (xcol) => buildFigure(table, opts({ x: 'time_s', traces: [own('chamber_psi', xcol)] })).layout.uirevision
    expect(rev('thrust_N')).not.toBe(rev(''))
    expect(rev('thrust_N')).toBe(rev('thrust_N'))
    const fig = buildFigure(
      table,
      opts({
        x: 'time_s',
        traces: [own('thrust_N', CUSTOM, { xexpr: 'time_s * 2' })],
        filter: 'Low-pass (Butterworth)',
        fp1: 20,
        fp2: 4,
      }),
    )
    expect(fig.notes.join()).toMatch(/fs ~ 500 Hz/) // the trace's own X runs at half the main rate
  })
})

describe('Fourier plots', () => {
  const rows = ['t,y,z,gap']
  for (let i = 0; i < 4096; i++) {
    const t = i / 1000
    rows.push(`${t},${2 * Math.sin(2 * Math.PI * 50 * t) + 0.5 * Math.sin(2 * Math.PI * 120 * t) + 7},${Math.sin(2 * Math.PI * 200 * t)},${i === 10 ? '' : 1}`)
  }
  const sig = parseCsv(rows.join('\n'), 'tones.csv')
  const spec = (o) => buildFigure(sig, opts({ kind: 'Spectrum', x: 't', traces: [tr('y')], fftWindow: 'None', ...o }))
  const peak = (d) => {
    let k = 1
    for (let i = 1; i < d.y.length; i++) if (d.y[i] > d.y[k]) k = i
    return { f: d.x[k], a: d.y[k] }
  }

  it('shows each tone at its frequency, with the sample rate taken from X', () => {
    const fig = spec({})
    const d = fig.data[0]
    expect(fig.layout.xaxis.title.text).toBe('frequency (1/t)')
    expect(fig.layout.yaxis.title.text).toBe('amplitude')
    const at = (f) => d.y[Math.round((f / 1000) * 4096)]
    expect(at(50)).toBeGreaterThan(1.8)
    expect(at(120)).toBeGreaterThan(0.3) // 120 Hz falls between two bins, so a plain (unwindowed) FFT reads it low
    expect(at(80)).toBeLessThan(0.05)
    expect(Math.abs(peak(d).f - 50)).toBeLessThan(0.5)
    expect(d.x[d.x.length - 1]).toBeCloseTo(500, 6) // Nyquist for 1 kHz sampling
    expect(fig.notes.join()).toMatch(/y: strongest peak at 50/)
  })

  it('removes the mean (the +7 offset) unless asked to keep it', () => {
    expect(spec({}).data[0].y[0]).toBeLessThan(0.01)
    expect(spec({ fftDetrend: false }).data[0].y[0]).toBeGreaterThan(6.9)
  })

  it('offers power and dB scales, and a typed sample rate overrides X', () => {
    const db = spec({ fftScale: 'dB' })
    expect(db.layout.yaxis.title.text).toBe('amplitude (dB)')
    expect(Math.max(...db.data[0].y)).toBeGreaterThan(5) // 20 log10 of an amplitude of ~2
    const power = spec({ fftScale: 'Power' })
    expect(Math.max(...power.data[0].y)).toBeGreaterThan(3)
    const hz = spec({ fftFs: '2000' })
    expect(hz.layout.xaxis.title.text).toBe('frequency (Hz)')
    expect(hz.data[0].x[hz.data[0].x.length - 1]).toBeCloseTo(1000, 6)
    expect(spec({ fftFs: 'abc' }).layout.xaxis.title.text).toBe('frequency (1/t)') // ignored
  })

  it('Welch averaging gives a coarser, shorter spectrum', () => {
    const fig = spec({ fftWelch: true, fftSeg: 512 })
    expect(fig.data[0].x).toHaveLength(257)
  })

  it('drops blank cells with a note, and overlays several traces', () => {
    const fig = buildFigure(sig, opts({ kind: 'Spectrum', x: 't', traces: [tr('gap'), tr('y'), tr('z')] }))
    expect(fig.notes.join()).toMatch(/gap: 1 blank cells dropped/)
    expect(fig.data.map((d) => d.name)).toEqual(['gap', 'y', 'z'])
  })

  it('analyses the filtered signal when a filter is chosen', () => {
    const plain = spec({})
    const lowpass = spec({ filter: 'Low-pass (Butterworth)', fp1: 80, fp2: 4 })
    const at = (fig, f) => fig.data[0].y[Math.round((f / 1000) * 4096)]
    expect(at(lowpass, 50)).toBeGreaterThan(1.5)
    expect(at(lowpass, 120)).toBeLessThan(at(plain, 120) * 0.5)
  })

  it('uses a log frequency axis on request, and says so when there is nothing to analyse', () => {
    expect(spec({ logx: true }).layout.xaxis.type).toBe('log')
    expect(buildFigure(sig, opts({ kind: 'Spectrum', traces: [tr(NONE)] })).message).toMatch(/Add a trace/)
    const tiny = parseCsv('t,y\n0,1\n1,2\n2,3', 'tiny.csv')
    expect(buildFigure(tiny, opts({ kind: 'Spectrum', x: 't', traces: [tr('y')] })).message).toBe('No valid points to analyse')
  })

  it('spectrograms are heatmaps of time against frequency, in dB by choice', () => {
    const fig = buildFigure(sig, opts({ kind: 'Spectrogram', x: 't', traces: [tr('y')], fftSeg: 256, fftScale: 'dB' }))
    const h = fig.data[0]
    expect(h.type).toBe('heatmap')
    expect(h.y).toHaveLength(129)
    expect(h.z).toHaveLength(129)
    expect(h.z[0]).toHaveLength(h.x.length)
    expect(h.zmax - h.zmin).toBe(80)
    expect(fig.layout.xaxis.title.text).toBe('time (t units)')
    const chart = chartFromFigure(fig)
    expect(chart.hover).toBe('cell')
    expect(chart.colorbar.title).toBe('amplitude (dB)')
    // the 50 Hz tone: the brightest row near 50 Hz in every frame
    const row = h.y.findIndex((f) => f >= 50)
    expect(h.z[row][3]).toBeGreaterThan(h.z[row + 20][3] + 20)
  })

  it('a spectrogram of several traces uses the first and says so', () => {
    const fig = buildFigure(sig, opts({ kind: 'Spectrogram', x: 't', traces: [tr('y'), tr('z')], fftSeg: 256 }))
    expect(fig.notes.join()).toMatch(/spectrogram of y/)
  })

  it('changing the sample rate resets the zoom, other tweaks do not', () => {
    const rev = (o) => spec(o).layout.uirevision
    expect(rev({ fftFs: '500' })).not.toBe(rev({}))
    expect(rev({ fftScale: 'dB' })).toBe(rev({}))
  })
})

describe('auto axis titles follow trace names', () => {
  const named = (col, name, side = 'L') => ({ col, side, name })

  it('uses the custom name for a single left trace and for the right axis', () => {
    const fig = buildFigure(
      table,
      opts({ x: 'time_s', traces: [named('chamber_psi', 'Chamber'), named('tank_psi', 'Tank, upstream', 'R')] }),
    )
    expect(fig.layout.yaxis.title.text).toBe('Chamber')
    expect(fig.layout.yaxis2.title.text).toBe('Tank, upstream')
    const two = buildFigure(
      table,
      opts({ x: 'time_s', traces: [named('thrust_N', 'Thrust', 'R'), named('tank_psi', 'Tank', 'R'), named('chamber_psi', 'Chamber')] }),
    )
    expect(two.layout.yaxis2.title.text).toBe('Thrust, Tank')
  })

  it('falls back to the column, keeps "value" for several left traces, and an explicit Y label still wins', () => {
    expect(buildFigure(table, opts({ x: 'time_s', traces: [tr('chamber_psi')] })).layout.yaxis.title.text).toBe('chamber_psi')
    expect(
      buildFigure(table, opts({ x: 'time_s', traces: [named('chamber_psi', 'A'), named('tank_psi', 'B')] })).layout.yaxis.title.text,
    ).toBe('value')
    expect(
      buildFigure(table, opts({ x: 'time_s', ylabel: 'Pressure', traces: [named('chamber_psi', 'A')] })).layout.yaxis.title.text,
    ).toBe('Pressure')
  })

  it('applies to the normalization suffix, bars, box / violin and the 2D histogram too', () => {
    expect(
      buildFigure(table, opts({ x: 'time_s', norm: 'Z-score', traces: [named('chamber_psi', 'Chamber')] })).layout.yaxis.title.text,
    ).toBe('Chamber [Z-score]')
    expect(buildFigure(table, opts({ kind: 'Bar', x: 'phase', traces: [named('chamber_psi', 'Chamber')] })).layout.yaxis.title.text).toBe('Chamber')
    for (const kind of ['Box', 'Violin']) {
      expect(buildFigure(table, opts({ kind, traces: [named('chamber_psi', 'Chamber')] })).layout.yaxis.title.text).toBe('Chamber')
    }
    expect(
      buildFigure(table, opts({ kind: '2D histogram', x: 'time_s', traces: [named('chamber_psi', 'Chamber')] })).layout.yaxis.title.text,
    ).toBe('Chamber')
  })
})

describe('custom Color by', () => {
  const scatter = (o) =>
    buildFigure(table, opts({ kind: 'Scatter', x: 'time_s', traces: [tr('thrust_N')], ...o }))
  const barTitle = (fig) => fig.data[0].marker.colorbar.title.text

  it('colors by a formula of the columns, titled with the formula text', () => {
    const fig = scatter({ colorBy: CUSTOM, colorExpr: 'tank_psi - chamber_psi' })
    expect(fig.message).toBeUndefined()
    expect(barTitle(fig)).toBe('tank_psi - chamber_psi')
    const c = fig.data[0].marker.color
    expect(c[100]).toBeCloseTo(table.cols.tank_psi.values[100] - table.cols.chamber_psi.values[100], 9)
  })

  it('takes a custom name for the color bar, for a plain column and for a formula', () => {
    expect(barTitle(scatter({ colorBy: 'tank_psi' }))).toBe('tank_psi')
    expect(barTitle(scatter({ colorBy: 'tank_psi', colorName: 'Tank pressure' }))).toBe('Tank pressure')
    expect(barTitle(scatter({ colorBy: CUSTOM, colorExpr: 'tank_psi / 2', colorName: ' Half tank ' }))).toBe('Half tank')
  })

  it('says why a broken or empty color formula colored nothing, without failing the plot', () => {
    const bad = scatter({ colorBy: CUSTOM, colorExpr: 'nope + 1' })
    expect(bad.notes.join()).toMatch(/Color formula: Unknown column 'nope'/)
    expect(bad.data.length).toBeGreaterThan(0)
    expect(bad.data[0].marker.colorscale).toBeUndefined()
    expect(scatter({ colorBy: CUSTOM, colorExpr: '  ' }).notes.join()).not.toMatch(/formula/)
  })

  it('is left alone by the table not being mutated, and non-scatter plots ignore it', () => {
    const names = [...table.names]
    scatter({ colorBy: CUSTOM, colorExpr: 'tank_psi * 2' })
    expect(table.names).toEqual(names)
    expect(buildFigure(table, opts({ x: 'time_s', traces: [tr('thrust_N')], colorBy: CUSTOM, colorExpr: 'tank_psi' })).data).toHaveLength(1)
  })
})

describe('opacity', () => {
  it('reaches every line-style plot, including Scatter', () => {
    for (const kind of ['Line', 'Scatter', 'Line + markers', 'Step', 'Area', 'Bar']) {
      const fig = buildFigure(table, opts({ kind, x: 'time_s', alpha: 0.3, traces: [tr('chamber_psi')] }))
      expect(chartFromFigure(fig).series[0].alpha, kind).toBe(0.3)
    }
  })
})

describe('sound sources', () => {
  const sound = (o) => buildFigure(table, opts({ x: 'time_s', traces: [tr('chamber_psi'), tr('tank_psi')], ...o })).sound

  it('offers each trace of a time-based plot, with every sample', () => {
    const s = sound({ maxPts: 1000 })
    expect(s.unit).toBe(1)
    expect(s.spectral).toBe(false)
    expect(s.traces.map((t) => t.name)).toEqual(['chamber_psi', 'tank_psi'])
    const signal = s.traces[0].load()
    expect(signal.y).toHaveLength(6000) // not the 1000 points that are drawn
    expect(signal.t[100]).toBeCloseTo(table.cols.time_s.values[100], 12)
    expect(chartFromFigure(buildFigure(table, opts({ x: 'time_s', traces: [tr('chamber_psi')] }))).sound).toBeTruthy()
  })

  it('is not offered where x is not time', () => {
    for (const kind of ['Bar', 'Histogram', 'Box', 'Violin', 'ECDF', 'Spectrum', '2D histogram', 'Correlation heatmap', 'Scatter matrix']) {
      expect(sound({ kind }), kind).toBeNull()
    }
    expect(sound({ x: 'phase' })).toBeNull()
    expect(sound({ traces: [tr(NONE)] })).toBeNull()
  })

  it('plays what the plot shows: normalization, filter, a trace X and a formula', () => {
    expect(sound({ norm: 'Subtract first value' }).traces[0].load().y[0]).toBe(0)
    const plain = sound({}).traces[0].load().y
    const smooth = sound({ filter: 'Moving average', fp1: 101 }).traces[0].load().y
    const spread = (a) => a.slice(2000, 2100).reduce((s, v, i, w) => s + Math.abs(v - (w[i - 1] ?? v)), 0)
    expect(spread(smooth)).toBeLessThan(spread(plain) / 5)
    const own = sound({ traces: [{ col: CUSTOM, side: 'L', expr: 'tank_psi * 2', xcol: CUSTOM, xexpr: 'time_s * 3' }] })
    const signal = own.traces[0].load()
    expect(signal.y[10]).toBeCloseTo(table.cols.tank_psi.values[10] * 2, 9)
    expect(signal.t[10]).toBeCloseTo(table.cols.time_s.values[10] * 3, 9)
  })

  it('counts date axes in milliseconds, and sorts an unordered X', () => {
    expect(sound({ x: 'stamp' }).unit).toBe(1000)
    const t = parseCsv('t,v\n3,30\n1,10\n2,20', 'u.csv')
    const signal = buildFigure(t, opts({ x: 't', traces: [tr('v')] })).sound.traces[0].load()
    expect(Array.from(signal.t)).toEqual([1, 2, 3])
    expect(Array.from(signal.y)).toEqual([10, 20, 30])
  })

  it('a spectrogram plays its one trace on its own time axis', () => {
    const s = sound({ kind: 'Spectrogram' })
    expect(s.spectral).toBe(true)
    expect(s.traces).toHaveLength(1)
    const signal = s.traces[0].load()
    expect(signal.t[0]).toBe(0)
    expect(signal.t[1000]).toBeCloseTo(1, 9)
  })

  it('keeps the same key through cosmetic changes, and changes it with the data', () => {
    const key = (o) => sound(o).traces[0].key
    expect(key({ theme: 'Light', lw: 3 })).toBe(key({}))
    expect(key({ filter: 'Median', fp1: 9 })).not.toBe(key({}))
    expect(key({ x: INDEX })).not.toBe(key({}))
    const other = buildFigure(hotfire(100), opts({ x: 'time_s', traces: [tr('chamber_psi')] })).sound.traces[0].key
    expect(other).not.toBe(key({}))
  })
})
