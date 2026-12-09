import { decimateIdx, finiteOnly, fmtCell, normalize, numericNames, take } from './data'
import { applyScale, spectrogram, spectrum } from './fft'
import { applyFilter, estimateFs, FilterError } from './filters'
import { normalizeColor, rgba } from './color'
import { reverseStops, scaleStops } from '../plot/colormap'
import { colorwayFor } from '../plot/theme'
import { evaluateColumn } from './expression'
import { AXIS2_KINDS, CUSTOM, FILTER_KINDS, INDEX, NONE } from './types'

const colorscale = (name, reverse) => (reverse ? reverseStops(name) : scaleStops(name))
// Timestamps stay as milliseconds since 1970; the canvas plot shows them as UTC, i.e. exactly what the file says.
const xOut = (xi, px) => (xi.kind === 'cat' ? Array.from(px, (v) => xi.labels[v]) : px)

// A trace's color is whatever the user picked for it, falling back to the palette slot it sits in.
const colorOf = (o, slot) =>
  normalizeColor(o.traces[slot]?.color ?? '') ?? colorwayFor(o.theme)[slot % colorwayFor(o.theme).length]

const num = (s) => {
  const v = Number(s)
  return s.trim() !== '' && Number.isFinite(v) ? v : null
}

function xValues(table, name) {
  const col = table.cols[name]
  if (name === INDEX || !col)
    return { vals: Float64Array.from({ length: table.n }, (_, i) => i), kind: 'num' }
  if (col.kind === 'str') {
    const seen = new Map()
    const codes = new Float64Array(table.n)
    col.values.forEach((s, i) => {
      if (!seen.has(s)) seen.set(s, seen.size)
      codes[i] = seen.get(s)
    })
    return { vals: codes, kind: 'cat', labels: [...seen.keys()] }
  }
  return { vals: col.values, kind: col.kind }
}

// Whether any trace is switched off with its swatch (so "nothing to plot" can say why).
const anyHidden = (o) => o.traces.some((t) => t.hidden && t.col && t.col !== NONE)

const NOTHING = (o) =>
  anyHidden(o) && !o.traces.some((t) => !t.hidden && t.col && t.col !== NONE)
    ? 'All traces are hidden — click a color swatch in the sidebar to show one'
    : 'Add a trace and choose a numeric Y column'

function activeTraces(table, o, notes) {
  const good = []
  const bad = []
  o.traces.forEach((t, slot) => {
    if (t.hidden) return
    if (!t.col || t.col === NONE || !table.cols[t.col]) return
    if (table.cols[t.col].kind === 'num')
      good.push({ slot, col: t.col, side: t.side, name: t.name?.trim() || t.col, xcol: t.xcol || '' })
    else bad.push(t.col)
  })
  if (bad.length) notes.push('skipped non-numeric: ' + [...new Set(bad)].join(', '))
  return good
}

const numCol = (table, name) => table.cols[name].values

function makeRange(lim, lo, hi, log) {
  const a = num(lim[0])
  const b = num(lim[1])
  if (a === null && b === null) return undefined
  const L = a ?? lo
  const H = b ?? hi
  if (log) return L > 0 && H > 0 ? [Math.log10(L), Math.log10(H)] : undefined
  return [L, H]
}

/** Zoom/pan survives filter, theme and style tweaks, but resets when the plot's structure changes. */
function revisionKey(o, tableName) {
  return [
    tableName,
    o.kind,
    o.x === CUSTOM ? `ƒ${o.xExpr}` : o.x,
    o.logx,
    o.logy,
    o.norm,
    o.xlim.join(),
    o.fftFs,
    o.ylim.join(),
    o.traces
      .map((t) => `${t.col === CUSTOM ? 'ƒ' + t.expr : t.col}@${t.side}~${t.xcol === CUSTOM ? 'ƒ' + t.xexpr : (t.xcol ?? '')}`)
      .join(),
  ].join('|')
}

// The layout every figure starts from; applyAxes adds titles, scale types and ranges.
function baseLayout(o, tableName) {
  return {
    title: { text: o.title || tableName },
    showlegend: o.legend,
    xaxis: { showgrid: o.grid },
    yaxis: {},
    uirevision: revisionKey(o, tableName),
  }
}

function applyAxes(layout, o, x, xlabel, ylabel, ext) {
  const xa = layout.xaxis
  const ya = layout.yaxis
  xa.title = { text: o.xlabel || xlabel }
  ya.title = { text: o.ylabel || ylabel }
  if (x?.kind === 'time') xa.type = 'date'
  else if (x?.kind === 'cat') {
    xa.type = 'category'
    xa.categoryarray = x.labels
    xa.tickangle = -45
  } else if (o.logx) xa.type = 'log'
  if (o.logy) ya.type = 'log'
  if (!x || x.kind === 'num') {
    const r = makeRange(o.xlim, ext.xmin, ext.xmax, o.logx)
    if (r) xa.range = r
  }
  const r = makeRange(o.ylim, ext.ymin, ext.ymax, o.logy)
  if (r) ya.range = r
}

const newExtent = () => ({ xmin: Infinity, xmax: -Infinity, ymin: Infinity, ymax: -Infinity })

function grow(ext, x, y) {
  for (let i = 0; i < x.length; i++) {
    if (x[i] < ext.xmin) ext.xmin = x[i]
    if (x[i] > ext.xmax) ext.xmax = x[i]
  }
  for (let i = 0; i < y.length; i++) {
    if (y[i] < ext.ymin) ext.ymin = y[i]
    if (y[i] > ext.ymax) ext.ymax = y[i]
  }
}

const empty = (message) => ({ data: [], layout: {}, notes: [], message })

function buildXY(table, o, notes) {
  const series = activeTraces(table, o, notes)
  if (!series.length) return empty(NOTHING(o))
  const xi = xValues(table, o.x)
  const useRight = AXIS2_KINDS.includes(o.kind) && new Set(series.map((s) => s.side)).size === 2
  const filtering = o.filter !== 'None' && FILTER_KINDS.includes(o.kind)
  const colorCol =
    o.kind === 'Scatter' && table.cols[o.colorBy]?.kind === 'num' ? numCol(table, o.colorBy) : null
  let cmin = Infinity
  let cmax = -Infinity
  if (colorCol) {
    for (const v of colorCol) {
      if (!Number.isFinite(v)) continue
      cmin = Math.min(cmin, v)
      cmax = Math.max(cmax, v)
    }
  }
  const data = []
  // names as shown in the legend (a trace's custom name, else its column), for the auto axis titles
  const leftNames = []
  const rightNames = []
  const ext = newExtent()
  for (const { slot, col, side, name, xcol } of series) {
    // A trace may have an X column of its own (data taken on another timescale). It is drawn against the same
    // axis, which still takes its scale, ticks and title from the main X; with a text main X there is no
    // numeric scale to share, so the main X is used.
    let sx = xi
    if (xcol && xi.kind !== 'cat') {
      const own = xValues(table, xcol)
      if (own.kind === 'cat') notes.push(`${col}: X column '${xcol}' is text, using the main X axis`)
      else sx = own
    }
    const right = useRight && side === 'R'
    ;(right ? rightNames : leftNames).push(name)
    const color = colorOf(o, slot)
    const y = numCol(table, col)
    const keep = []
    for (let i = 0; i < table.n; i++) {
      if (Number.isFinite(sx.vals[i]) && Number.isFinite(y[i]) && (!colorCol || Number.isFinite(colorCol[i])))
        keep.push(i)
    }
    if (!keep.length) {
      notes.push(`${col}: no valid points`)
      continue
    }
    const x = Float64Array.from(keep, (i) => sx.vals[i])
    const yy = normalize(
      Float64Array.from(keep, (i) => y[i]),
      o.norm,
    )
    const label = name + (right ? ' (right)' : '')
    let ys = yy
    if (filtering) {
      try {
        const res = applyFilter(yy, o.filter, o.fp1, o.fp2, estimateFs(x, sx.kind))
        ys = res.y
        if (res.info) notes.push(`${col}: ${res.info}`)
      } catch (e) {
        if (!(e instanceof FilterError)) throw e
        notes.push(`${col}: filter skipped (${e.message})`)
      }
    }
    const pts = decimateIdx(x.length, o.maxPts, o.kind === 'Scatter' ? undefined : ys)
    if (pts)
      notes.push(`${col}: downsampled ${x.length.toLocaleString()} -> ${pts.length.toLocaleString()} points`)
    const px = take(x, pts)
    const py = take(ys, pts)
    grow(ext, x, ys)
    const xs = xOut(xi, px)
    const axis = right ? 'y2' : 'y'
    if (o.kind === 'Scatter') {
      data.push({
        type: 'scatter',
        mode: 'markers',
        x: xs,
        y: py,
        name: label,
        yaxis: axis,
        opacity: o.alpha,
        marker: {
          size: o.ms * 1.6,
          ...(colorCol
            ? {
                color: take(
                  Float64Array.from(keep, (i) => colorCol[i]),
                  pts,
                ),
                colorscale: colorscale(o.cmap, o.cmapReverse),
                cmin,
                cmax,
                showscale: data.length === 0,
                colorbar: { title: { text: o.colorName?.trim() || o.colorBy } },
              }
            : { color }),
        },
      })
      continue
    }
    if (filtering && o.showRaw && ys !== yy) {
      const rp = decimateIdx(x.length, o.maxPts, yy)
      const rx = take(x, rp)
      data.push({
        type: 'scatter',
        mode: 'lines',
        x: xOut(xi, rx),
        y: take(yy, rp),
        yaxis: axis,
        showlegend: false,
        hoverinfo: 'skip',
        opacity: 0.25,
        line: { color, width: o.lw * 0.8 },
      })
    }
    data.push({
      type: 'scatter',
      x: xs,
      y: py,
      name: label,
      yaxis: axis,
      opacity: o.alpha,
      mode: o.kind === 'Line + markers' ? 'lines+markers' : 'lines',
      line: { color, width: o.lw, shape: o.kind === 'Step' ? 'hv' : 'linear' },
      ...(o.kind === 'Line + markers' ? { marker: { size: o.ms * 1.4, color } } : {}),
      ...(o.kind === 'Area' ? { fill: 'tozeroy', fillcolor: rgba(color, o.alpha * 0.35) } : {}),
    })
  }
  if (!data.length) return { ...empty('No valid points to plot'), notes }
  const suffix = o.norm === 'None' ? '' : ` [${o.norm}]`
  const layout = baseLayout(o, table.name)
  applyAxes(
    layout,
    o,
    xi,
    o.x !== INDEX ? o.x : 'row index',
    leftNames.length ? (leftNames.length === 1 ? leftNames[0] : 'value') + suffix : '',
    ext,
  )
  if (useRight) {
    layout.yaxis2 = { title: { text: rightNames.join(', ') + suffix }, type: o.logy ? 'log' : 'linear' }
  }
  if (colorCol) layout.showlegend = false
  return { data, layout, notes }
}

function buildBar(table, o, notes) {
  const series = activeTraces(table, o, notes)
  if (!series.length) return empty(NOTHING(o))
  const xi = xValues(table, o.x)
  let labels
  let heights
  if (xi.kind === 'cat') {
    notes.push('bar: mean of each Y per category')
    const k = xi.labels.length
    labels = xi.labels
    heights = series.map(({ col }) => {
      const y = numCol(table, col)
      const sum = new Float64Array(k)
      const cnt = new Float64Array(k)
      for (let i = 0; i < table.n; i++) {
        if (!Number.isFinite(y[i])) continue
        sum[xi.vals[i]] += y[i]
        cnt[xi.vals[i]]++
      }
      return sum.map((s, j) => (cnt[j] ? s / cnt[j] : 0))
    })
  } else {
    const n = Math.min(table.n, 300)
    if (table.n > 300) notes.push('bar chart limited to first 300 rows')
    const col = table.cols[o.x]
    labels = Array.from({ length: n }, (_, i) => (o.x === INDEX || !col ? String(i) : fmtCell(col, i)))
    heights = series.map(({ col }) =>
      numCol(table, col)
        .slice(0, n)
        .map((v) => (Number.isFinite(v) ? v : 0)),
    )
  }
  const pos = labels.map((_, i) => i)
  const step = Math.max(1, Math.ceil(labels.length / 30))
  const data = series.map(({ slot, name }, j) => ({
    type: 'bar',
    x: pos,
    y: normalize(heights[j], o.norm),
    name,
    opacity: o.alpha,
    marker: { color: colorOf(o, slot) },
  }))
  const layout = baseLayout(o, table.name)
  applyAxes(
    layout,
    { ...o, logx: false }, // bars sit at positions 0, 1, 2…, which have no log scale
    null,
    o.x !== INDEX ? o.x : 'row index',
    series.length === 1 ? series[0].name : 'value',
    newExtent(),
  )
  Object.assign(layout.xaxis, {
    tickmode: 'array',
    tickvals: pos.filter((i) => i % step === 0),
    ticktext: labels.filter((_, i) => i % step === 0),
    tickangle: -45,
  })
  return { data, layout, notes }
}

const thin = (a, max, notes, what) => {
  const idx = decimateIdx(a.length, max)
  if (idx) notes.push(`${what}: subsampled to ${max.toLocaleString()} points`)
  return take(a, idx)
}

function buildDist(table, o, notes) {
  const series = activeTraces(table, o, notes)
  if (!series.length) return empty(NOTHING(o))
  const prepared = series
    .map((s) => ({ ...s, vals: normalize(finiteOnly(numCol(table, s.col)), o.norm) }))
    .filter((s) => s.vals.length)
  if (!prepared.length) return empty('Selected columns have no valid values')
  const layout = baseLayout(o, table.name)
  const data = []
  let xlabel = 'value'
  let ylabel = ''
  const ext = newExtent()
  if (o.kind === 'Histogram') {
    let lo = Infinity
    let hi = -Infinity
    for (const s of prepared) {
      for (let i = 0; i < s.vals.length; i++) {
        lo = Math.min(lo, s.vals[i])
        hi = Math.max(hi, s.vals[i])
      }
    }
    const bins = Math.max(2, Math.round(o.bins))
    const size = hi > lo ? (hi - lo) / bins : 1
    for (const s of prepared) {
      const counts = new Float64Array(bins)
      for (let i = 0; i < s.vals.length; i++)
        counts[Math.min(bins - 1, Math.floor((s.vals[i] - lo) / size))]++
      const y = o.density ? counts.map((c) => c / (s.vals.length * size)) : counts
      data.push({
        type: 'bar',
        name: s.name,
        x: Array.from(y, (_, b) => lo + (b + 0.5) * size),
        y,
        width: size,
        opacity: prepared.length === 1 ? o.alpha : Math.min(o.alpha, 0.55),
        marker: { color: colorOf(o, s.slot) },
      })
    }
    ylabel = o.density ? 'density' : 'count'
    ext.xmin = lo
    ext.xmax = hi
  } else if (o.kind === 'Box' || o.kind === 'Violin') {
    const cap = o.kind === 'Box' ? 50000 : 20000
    for (const s of prepared) {
      const v = thin(s.vals, cap, notes, `${s.col}`)
      const color = colorOf(o, s.slot)
      data.push(
        o.kind === 'Box'
          ? {
              type: 'box',
              y: v,
              name: s.name,
              boxpoints: v.length <= 20000 ? 'outliers' : false,
              line: { color },
            }
          : {
              type: 'violin',
              y: v,
              name: s.name,
              line: { color },
              fillcolor: rgba(color, 0.4),
            },
      )
    }
    xlabel = ''
  } else {
    for (const s of prepared) {
      const sorted = Float64Array.from(s.vals).sort()
      const idx = decimateIdx(sorted.length, o.maxPts)
      const ys = Float64Array.from({ length: sorted.length }, (_, i) => (i + 1) / sorted.length)
      data.push({
        type: 'scatter',
        mode: 'lines',
        x: take(sorted, idx),
        y: take(ys, idx),
        name: s.name,
        opacity: o.alpha,
        line: { shape: 'hv', color: colorOf(o, s.slot), width: o.lw },
      })
    }
    ylabel = 'cumulative fraction'
  }
  applyAxes(layout, o, null, xlabel, ylabel, ext)
  if (o.kind === 'Box' || o.kind === 'Violin') {
    layout.yaxis.title = { text: o.ylabel || (prepared.length === 1 ? prepared[0].name : 'value') }
    layout.showlegend = false
  }
  return { data, layout, notes }
}

function histogram2d(table, o, notes) {
  const series = activeTraces(table, o, notes)
  if (!series.length) return empty(NOTHING(o))
  const xi = xValues(table, o.x)
  if (xi.kind !== 'num') return empty('2D histogram needs a numeric X column')
  const y = numCol(table, series[0].col)
  const px = []
  const py = []
  let xlo = Infinity,
    xhi = -Infinity,
    ylo = Infinity,
    yhi = -Infinity
  for (let i = 0; i < table.n; i++) {
    if (!Number.isFinite(xi.vals[i]) || !Number.isFinite(y[i])) continue
    px.push(xi.vals[i])
    py.push(y[i])
    xlo = Math.min(xlo, xi.vals[i])
    xhi = Math.max(xhi, xi.vals[i])
    ylo = Math.min(ylo, y[i])
    yhi = Math.max(yhi, y[i])
  }
  if (!px.length) return empty('No valid points')
  const b = Math.max(2, Math.round(o.bins))
  const xs = xhi > xlo ? (xhi - xlo) / b : 1
  const ys = yhi > ylo ? (yhi - ylo) / b : 1
  const z = Array.from({ length: b }, () => new Array(b).fill(null))
  for (let i = 0; i < px.length; i++) {
    const cx = Math.min(b - 1, Math.floor((px[i] - xlo) / xs))
    const cy = Math.min(b - 1, Math.floor((py[i] - ylo) / ys))
    z[cy][cx] = (z[cy][cx] ?? 0) + 1
  }
  const layout = baseLayout(o, table.name)
  applyAxes(layout, o, xi, o.x !== INDEX ? o.x : 'row index', series[0].name, newExtent())
  layout.showlegend = false
  return {
    data: [
      {
        type: 'heatmap',
        z,
        x: Array.from({ length: b }, (_, i) => xlo + (i + 0.5) * xs),
        y: Array.from({ length: b }, (_, i) => ylo + (i + 0.5) * ys),
        colorscale: colorscale(o.cmap, o.cmapReverse),
        colorbar: { title: { text: 'count' } },
      },
    ],
    layout,
    notes,
  }
}

function matrixColumns(table, o, notes, fallback) {
  const cols = [...new Set(activeTraces(table, o, notes).map((s) => s.col))]
  return cols.length ? cols : numericNames(table).slice(0, fallback)
}

export function pairCorr(arrs) {
  return arrs
    .map((a, i) =>
      arrs.map((b, j) => {
        if (j < i) return null
        let n = 0,
          sa = 0,
          sb = 0
        for (let k = 0; k < a.length; k++) {
          if (!Number.isFinite(a[k]) || !Number.isFinite(b[k])) continue
          n++
          sa += a[k]
          sb += b[k]
        }
        if (n < 3) return null
        const ma = sa / n,
          mb = sb / n
        let cov = 0,
          va = 0,
          vb = 0
        for (let k = 0; k < a.length; k++) {
          if (!Number.isFinite(a[k]) || !Number.isFinite(b[k])) continue
          cov += (a[k] - ma) * (b[k] - mb)
          va += (a[k] - ma) ** 2
          vb += (b[k] - mb) ** 2
        }
        return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : null
      }),
    )
    .map((row, i, m) => row.map((v, j) => (j < i ? m[j][i] : v)))
}

function buildCorr(table, o, notes) {
  let cols = matrixColumns(table, o, notes, 40)
  if (cols.length < 2) return empty('Need at least two numeric columns')
  if (cols.length > 40) cols = cols.slice(0, 40)
  const z = pairCorr(cols.map((c) => numCol(table, c)))
  const layout = baseLayout(o, table.name)
  // the axes are column names: typed limits mean nothing here
  applyAxes(layout, { ...o, xlim: ['', ''], ylim: ['', ''] }, null, '', '', newExtent())
  Object.assign(layout.yaxis, { autorange: 'reversed', title: { text: '' } })
  Object.assign(layout.xaxis, { tickangle: -45, title: { text: '' } })
  layout.showlegend = false
  return {
    data: [
      {
        type: 'heatmap',
        z,
        x: cols,
        y: cols,
        zmin: -1,
        zmax: 1,
        fixedscale: true,
        colorscale: 'RdBu',
        colorbar: { title: { text: 'correlation' } },
        xgap: 1,
        ...(cols.length <= 12 ? { texttemplate: '%{z:.2f}' } : {}),
      },
    ],
    layout,
    notes,
  }
}

function buildMatrix(table, o, notes) {
  let cols = matrixColumns(table, o, notes, 4)
  if (cols.length < 2) return empty('Need at least two numeric columns')
  if (cols.length > 6) {
    notes.push('showing first 6 columns')
    cols = cols.slice(0, 6)
  }
  const arrs = cols.map((c) => numCol(table, c))
  const rows = []
  for (let i = 0; i < table.n; i++) if (arrs.every((a) => Number.isFinite(a[i]))) rows.push(i)
  const idx = decimateIdx(rows.length, 4000)
  const pick = Int32Array.from(idx ? Array.from(idx, (k) => rows[k]) : rows)
  const layout = baseLayout(o, table.name)
  layout.showlegend = false
  return {
    data: [
      {
        type: 'splom',
        dimensions: cols.map((c, k) => ({ label: c, values: take(arrs[k], pick) })),
        marker: {
          size: Math.max(o.ms, 2),
          opacity: o.alpha * 0.6,
          color: colorOf(
            o,
            Math.max(
              0,
              o.traces.findIndex((t) => t.col && t.col !== NONE),
            ),
          ),
        },
      },
    ],
    layout,
    notes,
  }
}

// --- Fourier analysis -----------------------------------------------------------------------------------

const positive = (text) => {
  const v = num(text ?? '')
  return v > 0 ? v : null
}

const SCALE_LABELS = { Amplitude: 'amplitude', Power: 'power', dB: 'amplitude (dB)' }

/**
 * The valid samples of one trace, normalized and filtered like the other plots, and the sample rate to analyse
 * them at: the typed one, else the median spacing of the X column (cycles per X unit; Hz when X is in seconds).
 */
function spectralSignal(table, o, col, xi, notes) {
  const y = numCol(table, col)
  const rows = []
  for (let i = 0; i < table.n; i++) if (Number.isFinite(y[i])) rows.push(i)
  if (rows.length < 4) {
    notes.push(`${col}: not enough valid points for a spectrum`)
    return null
  }
  if (rows.length < table.n) notes.push(`${col}: ${table.n - rows.length} blank cells dropped (the data is treated as evenly sampled)`)
  const typed = positive(o.fftFs)
  const fs = typed ?? (xi.kind === 'cat' ? 1 : estimateFs(Float64Array.from(rows, (i) => xi.vals[i]), xi.kind))
  let values = normalize(Float64Array.from(rows, (i) => y[i]), o.norm)
  if (o.filter !== 'None') {
    try {
      const res = applyFilter(values, o.filter, o.fp1, o.fp2, fs)
      values = res.y
      if (res.info) notes.push(`${col}: ${res.info}`)
    } catch (e) {
      if (!(e instanceof FilterError)) throw e
      notes.push(`${col}: filter skipped (${e.message})`)
    }
  }
  return { values, fs }
}

// Axis wording: Hz when the sample rate was typed in or X is a date column, otherwise "per X unit".
function spectralUnits(o, xi) {
  const hz = positive(o.fftFs) !== null || xi.kind === 'time'
  return {
    freq: hz ? 'frequency (Hz)' : o.x === INDEX ? 'frequency (cycles/sample)' : `frequency (1/${o.x === CUSTOM ? 'X' : o.x})`,
    time: hz ? 'time (s)' : o.x === INDEX ? 'sample' : `time (${o.x === CUSTOM ? 'X' : o.x} units)`,
  }
}

function buildSpectrum(table, o, notes) {
  const series = activeTraces(table, o, notes)
  if (!series.length) return empty(NOTHING(o))
  const xi = xValues(table, o.x)
  const data = []
  const ext = newExtent()
  for (const { slot, col, name } of series) {
    const signal = spectralSignal(table, o, col, xi, notes)
    if (!signal) continue
    let sp
    try {
      sp = spectrum(signal.values, signal.fs, {
        window: o.fftWindow,
        detrend: o.fftDetrend,
        welch: o.fftWelch,
        seg: o.fftSeg,
      })
    } catch (e) {
      notes.push(`${col}: ${e.message}`)
      continue
    }
    let best = 1
    for (let k = 2; k < sp.amp.length; k++) if (sp.amp[k] > sp.amp[best]) best = k
    notes.push(`${col}: strongest peak at ${Number(sp.freq[best].toPrecision(5))} (amplitude ${Number(sp.amp[best].toPrecision(4))})`)
    const y = applyScale(sp.amp, o.fftScale)
    const pts = decimateIdx(y.length, o.maxPts, y)
    const fx = take(sp.freq, pts)
    const fy = take(y, pts)
    grow(ext, fx, fy)
    data.push({
      type: 'scatter',
      mode: 'lines',
      x: fx,
      y: fy,
      name,
      opacity: o.alpha,
      line: { color: colorOf(o, slot), width: o.lw },
    })
  }
  if (!data.length) return { ...empty('No valid points to analyse'), notes }
  const units = spectralUnits(o, xi)
  const layout = baseLayout(o, table.name)
  applyAxes(layout, o, null, units.freq, SCALE_LABELS[o.fftScale] ?? 'amplitude', ext)
  return { data, layout, notes }
}

function buildSpectrogram(table, o, notes) {
  const series = activeTraces(table, o, notes)
  if (!series.length) return empty(NOTHING(o))
  if (series.length > 1) notes.push(`spectrogram of ${series[0].col} (it shows one trace)`)
  const xi = xValues(table, o.x)
  const signal = spectralSignal(table, o, series[0].col, xi, notes)
  if (!signal) return { ...empty('Not enough valid points for a spectrogram'), notes }
  let g
  try {
    g = spectrogram(signal.values, signal.fs, { window: o.fftWindow, detrend: o.fftDetrend, size: o.fftSeg })
  } catch (e) {
    return { ...empty(e.message), notes }
  }
  const rows = g.z.length
  const frames = g.times.length
  const flat = new Float64Array(rows * frames)
  g.z.forEach((row, r) => flat.set(row, r * frames))
  const scaled = applyScale(flat, o.fftScale)
  let peak = -Infinity
  for (let i = 0; i < scaled.length; i++) if (scaled[i] > peak) peak = scaled[i]
  const z = Array.from({ length: rows }, (_, r) => Array.from(scaled.subarray(r * frames, (r + 1) * frames)))
  const units = spectralUnits(o, xi)
  const layout = baseLayout(o, table.name)
  applyAxes(layout, o, null, units.time, units.freq, newExtent())
  layout.showlegend = false
  return {
    data: [
      {
        type: 'heatmap',
        z,
        x: Array.from(g.times),
        y: Array.from(g.freq),
        colorscale: colorscale(o.cmap, o.cmapReverse),
        // in dB, the colors cover the top 80 dB: a quieter floor would otherwise swallow the interesting part
        zmin: o.fftScale === 'dB' ? peak - 80 : 0,
        zmax: peak,
        ...(o.fftScale === 'dB' ? { maxspan: 80 } : {}),
        colorbar: { title: { text: SCALE_LABELS[o.fftScale] ?? 'amplitude' } },
      },
    ],
    layout,
    notes,
  }
}

/**
 * Turn the formula X axis / formula traces into ordinary derived columns. Each formula's column is named
 * after its own text, so legends and axis titles read "chamber_psi - tank_psi" with no extra plumbing, and
 * every plot type downstream just sees another numeric column. A formula that fails (typo, unknown column)
 * becomes a note and its trace is dropped; a failed X formula falls back to the row index.
 *
 * @returns {{ table: object, opts: object }} The table with derived columns added, and opts pointing at them
 */
function resolveFormulas(table, o, notes) {
  const usesFormula =
    o.x === CUSTOM || o.colorBy === CUSTOM || o.traces.some((t) => t.col === CUSTOM || t.xcol === CUSTOM)
  if (!usesFormula) return { table, opts: o }

  const derived = { ...table, names: [...table.names], cols: { ...table.cols } }

  const resolve = (expr, what) => {
    const text = expr.trim()
    if (!text) return null
    try {
      const values = evaluateColumn(table, text)
      if (!derived.cols[text]) {
        derived.names.push(text)
        derived.cols[text] = { kind: 'num', values }
      }
      return text
    } catch (error) {
      notes.push(`${what} formula: ${error.message}`)
      return null
    }
  }

  const x = o.x === CUSTOM ? (resolve(o.xExpr, 'X') ?? INDEX) : o.x
  const colorBy = o.colorBy === CUSTOM ? (resolve(o.colorExpr ?? '', 'Color') ?? NONE) : o.colorBy
  const traces = o.traces.map((t) => {
    if (t.hidden) return t
    const next = { ...t }
    if (t.col === CUSTOM) next.col = resolve(t.expr, 'Trace') ?? NONE
    if (t.xcol === CUSTOM) next.xcol = resolve(t.xexpr ?? '', 'Trace X') ?? ''
    return next
  })

  return { table: derived, opts: { ...o, x, colorBy, traces } }
}

// --- sound ----------------------------------------------------------------------------------------------

// the plots whose x axis is time, so that a trace can be heard
const SOUND_KINDS = ['Line', 'Line + markers', 'Step', 'Area', 'Scatter', 'Spectrogram']

const tableIds = new WeakMap()
let nextTableId = 0
const tableId = (table) => {
  if (!tableIds.has(table)) tableIds.set(table, ++nextTableId)
  return tableIds.get(table)
}

// every sample of one trace against its X (not the thinned points drawn), normalized and filtered like the plot
function soundSignal(table, o, { col, xcol }, xi) {
  const own = xcol ? xValues(table, xcol) : xi
  const sx = own.kind === 'cat' ? xi : own
  const y = numCol(table, col)
  const keep = []
  for (let i = 0; i < table.n; i++) if (Number.isFinite(sx.vals[i]) && Number.isFinite(y[i])) keep.push(i)
  for (let k = 1; k < keep.length; k++) {
    if (sx.vals[keep[k]] < sx.vals[keep[k - 1]]) {
      keep.sort((a, b) => sx.vals[a] - sx.vals[b])
      break
    }
  }
  const t = Float64Array.from(keep, (i) => sx.vals[i])
  let values = normalize(Float64Array.from(keep, (i) => y[i]), o.norm)
  if (o.filter !== 'None' && FILTER_KINDS.includes(o.kind)) {
    try {
      values = applyFilter(values, o.filter, o.fp1, o.fp2, estimateFs(t, sx.kind)).y
    } catch (e) {
      if (!(e instanceof FilterError)) throw e // the plot already says why the filter was skipped
    }
  }
  return { t, y: values }
}

/**
 * What can be played for a figure: one entry per trace, each loading its samples only when asked. `key` changes
 * whenever the samples would (so a theme or color change doesn't restart playback), and `unit` is how many x
 * units make a second (X is taken to be seconds; date axes are in milliseconds).
 */
function soundOf(rawTable, table, o, rawOpts) {
  if (!SOUND_KINDS.includes(o.kind)) return null
  const series = activeTraces(table, o, [])
  const xi = xValues(table, o.x)
  const spectral = o.kind === 'Spectrogram'
  if (!series.length || (!spectral && xi.kind === 'cat')) return null
  const keyOf = (slot) => {
    const t = rawOpts.traces[slot]
    return JSON.stringify([
      tableId(rawTable),
      o.kind === 'Spectrogram',
      t.col,
      t.expr,
      t.xcol,
      t.xexpr,
      rawOpts.x,
      rawOpts.xExpr,
      o.norm,
      o.filter,
      o.fp1,
      o.fp2,
      spectral && o.fftFs,
    ])
  }
  return {
    spectral,
    unit: !spectral && xi.kind === 'time' ? 1000 : 1,
    traces: (spectral ? series.slice(0, 1) : series).map((s) => ({
      name: s.name,
      key: keyOf(s.slot),
      load: () => {
        if (!spectral) return soundSignal(table, o, s, xi)
        // the spectrogram's time axis counts from the first sample at the analysis rate: so does its sound
        const signal = spectralSignal(table, o, s.col, xi, [])
        if (!signal) return { t: new Float64Array(0), y: new Float64Array(0) }
        return { t: Float64Array.from(signal.values, (_, i) => i / signal.fs), y: signal.values }
      },
    })),
  }
}

export function buildFigure(rawTable, rawOpts) {
  if (!rawTable) return empty('Choose a CSV file from the drop-down above')
  const notes = []
  const { table, opts: o } = resolveFormulas(rawTable, rawOpts, notes)
  let fig
  if (o.kind === 'Bar') fig = buildBar(table, o, notes)
  else if (['Line', 'Scatter', 'Line + markers', 'Step', 'Area'].includes(o.kind))
    fig = buildXY(table, o, notes)
  else if (['Histogram', 'Box', 'Violin', 'ECDF'].includes(o.kind)) fig = buildDist(table, o, notes)
  else if (o.kind === '2D histogram') fig = histogram2d(table, o, notes)
  else if (o.kind === 'Correlation heatmap') fig = buildCorr(table, o, notes)
  else if (o.kind === 'Spectrum') fig = buildSpectrum(table, o, notes)
  else if (o.kind === 'Spectrogram') fig = buildSpectrogram(table, o, notes)
  else fig = buildMatrix(table, o, notes)
  // A trace that only failed because of its formula should say so, not just "add a trace".
  const formulaError = notes.find((n) => /^Trace formula:/.test(n)) ?? notes.find((n) => /formula:/.test(n))
  if (fig.message && formulaError) fig.message = formulaError

  const sound = fig.message ? null : soundOf(rawTable, table, o, rawOpts)
  return { ...fig, notes, kind: o.kind, theme: o.theme, fonts: { title: o.titleSize, label: o.labelSize }, sound }
}
