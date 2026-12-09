import { fmtTime } from './data'
import { evaluateColumn, renameColumnInExpression } from './expression'
import { INDEX, NONE } from './types'

// Edits to a loaded table. A table is { name, n, names, cols: { [name]: { kind, values } } }; every function
// here returns a new table (sharing the columns it didn't touch) and leaves the one it was given alone.

/** `base` if no column has that name, else base_2, base_3, ... */
export function uniqueName(table, base) {
  const root = base.trim() || 'column'
  let name = root
  for (let k = 2; table.names.includes(name); k++) name = `${root}_${k}`
  return name
}

function checkName(table, name, except) {
  const clean = name.trim()
  if (!clean) throw new Error('A column needs a name')
  if (clean !== except && table.names.includes(clean)) throw new Error(`There is already a column called '${clean}'`)
  return clean
}

export function renameColumn(table, from, to) {
  const name = checkName(table, to, from)
  if (name === from) return table
  const names = table.names.map((n) => (n === from ? name : n))
  const cols = {}
  for (const n of table.names) cols[n === from ? name : n] = table.cols[n]
  return { ...table, names, cols }
}

export function removeColumn(table, name) {
  const cols = { ...table.cols }
  delete cols[name]
  return { ...table, names: table.names.filter((n) => n !== name), cols }
}

/** Move a column so it ends up at `index` (0 is first); an index past either end goes to that end. */
export function moveColumnTo(table, name, index) {
  const at = table.names.indexOf(name)
  if (at < 0) return table
  const to = Math.min(Math.max(index, 0), table.names.length - 1)
  if (to === at) return table
  const names = table.names.filter((n) => n !== name)
  names.splice(to, 0, name)
  return { ...table, names }
}

/**
 * Add a numeric column computed from a formula of the existing columns. The values are worked out now and
 * stored (they do not follow later edits to the columns they came from).
 *
 * @throws if the name is empty or taken, or the formula is wrong
 */
export function addFormulaColumn(table, name, expr) {
  const clean = checkName(table, name)
  const values = evaluateColumn(table, expr)
  return { table: { ...table, names: [...table.names, clean], cols: { ...table.cols, [clean]: { kind: 'num', values } } }, name: clean }
}

// --- keeping the plot options pointing at the right columns --------------------------------------------

const mapTraces = (opts, fn) => ({ ...opts, traces: opts.traces.map(fn) })

/** The plot options after column `from` was renamed to `to`: picks and formulas follow the new name. */
export function renameInOpts(opts, from, to) {
  const re = (expr) => (expr ? renameColumnInExpression(expr, from, to) : expr)
  const swap = (v) => (v === from ? to : v)
  return {
    ...mapTraces(opts, (t) => ({
      ...t,
      col: swap(t.col),
      xcol: swap(t.xcol),
      expr: re(t.expr),
      xexpr: re(t.xexpr),
    })),
    x: swap(opts.x),
    colorBy: swap(opts.colorBy),
    xExpr: re(opts.xExpr),
    colorExpr: re(opts.colorExpr),
  }
}

/** The plot options after column `name` was removed: whatever used it falls back to its default. */
export function dropFromOpts(opts, name) {
  return {
    ...mapTraces(opts, (t) => ({
      ...t,
      col: t.col === name ? NONE : t.col,
      xcol: t.xcol === name ? '' : t.xcol,
    })),
    x: opts.x === name ? INDEX : opts.x,
    colorBy: opts.colorBy === name ? NONE : opts.colorBy,
  }
}

// --- saving --------------------------------------------------------------------------------------------

const quote = (s) => (/[",\n\r]/.test(s) || s !== s.trim() ? `"${s.replaceAll('"', '""')}"` : s)

function cell(col, i) {
  const v = col.values[i]
  if (col.kind === 'str') return quote(v)
  if (!Number.isFinite(v)) return ''
  return col.kind === 'time' ? fmtTime(v) : String(v)
}

/** The table as comma-separated text, numbers at full precision and times as "YYYY-MM-DD HH:MM:SS". */
export function toCsv(table) {
  const lines = [table.names.map(quote).join(',')]
  const cols = table.names.map((n) => table.cols[n])
  for (let i = 0; i < table.n; i++) lines.push(cols.map((c) => cell(c, i)).join(','))
  return lines.join('\n') + '\n'
}

/** "run.csv" -> "run_edited.csv" */
export function editedFileName(name) {
  const m = /^(.*?)(\.[^./\\]+)?$/.exec((name || 'data').replace(/[\\/:*?"<>|]+/g, '_'))
  return `${m[1] || 'data'}_edited${m[2] ?? '.csv'}`
}
