// When part of a plot is zoomed into, its colors are re-spread over just the values in view, so the whole
// colormap is used on what you are looking at. This works out those values and returns the chart recolored.

const overlaps = (center, size, [lo, hi]) => center + size / 2 > lo && center - size / 2 < hi
const within = (v, [lo, hi]) => v >= lo && v <= hi

// lowest and highest color value among the points of one scatter series that are inside the window
function pointExtent(s, ranges, out) {
  const yr = ranges[s.axis]
  const { values } = s.colors
  for (let i = 0; i < s.x.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v) || !within(s.x[i], ranges.x) || !within(s.y[i], yr)) continue
    if (v < out[0]) out[0] = v
    if (v > out[1]) out[1] = v
  }
}

// the same for the cells of a heatmap that show at least partly
function cellExtent(g, ranges, out) {
  for (let r = 0; r < g.ny; r++) {
    if (!overlaps(g.ys[r], g.dy, ranges.y)) continue
    for (let c = 0; c < g.nx; c++) {
      const v = g.z[r * g.nx + c]
      if (!Number.isFinite(v) || !overlaps(g.xs[c], g.dx, ranges.x)) continue
      if (v < out[0]) out[0] = v
      if (v > out[1]) out[1] = v
    }
  }
}

/**
 * The chart with its color scale fitted to what the ranges show. Colored scatter points and heatmap cells
 * share the one color bar. Charts without data colors, scales that must stay put (a correlation's -1 to 1) and
 * windows with nothing in them come back unchanged.
 *
 * @param {object} chart a chart spec from chartFromFigure()
 * @param {{x: number[], y: number[], y2: number[]|null}} ranges what each axis currently shows
 */
export function fitColors(chart, ranges) {
  if (!chart.colorbar || chart.series.some((s) => s.grid?.fixed)) return chart
  const out = [Infinity, -Infinity]
  let maxSpan = Infinity
  for (const s of chart.series) {
    if (s.colors) pointExtent(s, ranges, out)
    else if (s.grid) {
      cellExtent(s.grid, ranges, out)
      if (s.grid.maxSpan) maxSpan = s.grid.maxSpan
    }
  }
  let [cmin, cmax] = out
  if (!(cmax >= cmin)) return chart
  // a decibel scale covers at most so many dB below the loudest value in view
  cmin = Math.max(cmin, cmax - maxSpan)
  if (cmax === cmin) {
    cmin -= 0.5
    cmax += 0.5
  }
  return {
    ...chart,
    colorbar: { ...chart.colorbar, cmin, cmax },
    series: chart.series.map((s) => {
      if (s.colors) return { ...s, colors: { ...s.colors, cmin, cmax } }
      if (s.grid) return { ...s, grid: { ...s.grid, cmin, cmax } }
      return s
    }),
  }
}
