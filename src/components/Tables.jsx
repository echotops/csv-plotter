import { useMemo, useRef, useState } from 'react'
import { useDismiss } from '../hooks'
import { describe, fmtCell } from '../lib/data'
import { checkExpression } from '../lib/expression'
import { FormulaInput } from './FormulaInput'

const ROW_LIMIT = 2000

const wrapClass = (view) =>
  ['table-wrap', view.rowLines && 'row-lines', view.colLines && 'col-lines', view.stripes && 'stripes']
    .filter(Boolean)
    .join(' ')

// The gear button and the little panel it opens, for the lines and stripes of the Data and Stats tables.
function TableSettings({ view, onChange, lineNumbers = true }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useDismiss(box, open, () => setOpen(false))
  const options = [
    ['rowLines', 'Row lines'],
    ['colLines', 'Column lines'],
    ['stripes', 'Alternating row colors'],
    ...(lineNumbers ? [['lineNumbers', 'Line numbers']] : []),
  ]
  return (
    <div className="table-settings" ref={box}>
      <button
        className={open ? 'btn small icon open' : 'btn small icon'}
        aria-label="Table settings"
        aria-expanded={open}
        title="Table settings"
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </button>
      {open && (
        <div className="settings-pop" role="dialog" aria-label="Table settings">
          {options.map(([key, text]) => (
            <label key={key} className="check">
              <input type="checkbox" checked={view[key]} onChange={(e) => onChange({ ...view, [key]: e.target.checked })} />
              {text}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

// A column heading you can type over: Enter or leaving the box renames the column (an empty or taken name is
// refused and the old one comes back), Esc puts the old name back.
function ColumnName({ name, onRename, onMove }) {
  const [text, setText] = useState(name)
  const commit = () => {
    if (text === name) return
    if (!onRename(name, text)) setText(name)
  }
  return (
    <input
      className="col-name"
      value={text}
      size={Math.max(4, text.length)}
      spellCheck={false}
      title="Click to rename · drag any part of the column sideways to move it (or Alt+← / Alt+→ here)"
      aria-label={`Name of column ${name}`}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault()
          onMove(e.key === 'ArrowLeft' ? -1 : 1)
        } else if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape') {
          setText(name)
          e.currentTarget.blur()
        }
      }}
    />
  )
}

// New column from a formula of the others, e.g. thrust_N / 1000. The values are computed once and stored.
function AddColumn({ table, actions, onClose }) {
  const [name, setName] = useState('')
  const [expr, setExpr] = useState('')
  const ready = expr.trim() !== '' && !checkExpression(table, expr)
  const submit = () => {
    if (!ready) return
    if (actions.add(name.trim() || expr.trim(), expr)) onClose()
  }
  return (
    <div className="add-column">
      <label className="field">
        <span>New column name (blank = the formula text)</span>
        <input
          type="text"
          value={name}
          placeholder={expr.trim() || 'new_column'}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
      </label>
      <div className="field">
        <span>Formula of the other columns</span>
        <FormulaInput value={expr} onChange={setExpr} table={table} placeholder="e.g. thrust_N / 1000" />
      </div>
      <div className="add-column-buttons">
        <button className="btn small" disabled={!ready} onClick={submit}>
          Add column
        </button>
        <button className="btn small" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/**
 * The table, with its columns editable: type over a heading to rename (Alt+←/→ in the box moves the column),
 * drag a heading sideways to reorder, ✕ to remove, "Add column" for one computed from a formula, and
 * "Download CSV" for the result. Individual cells are not editable.
 */
export function DataTable({ table, edited, message, actions, view, onView }) {
  const [adding, setAdding] = useState(false)
  const [drag, setDrag] = useState(null) // { name, to, left, width, line, height } while a heading is being dragged
  const wrap = useRef(null)
  const grid = useRef(null)
  const heads = useRef(new Map())
  const latest = useRef(null)
  const rows = Math.min(table.n, ROW_LIMIT)
  const last = table.names.length - 1

  // Press anywhere on a column (heading or cell, but not its name box or buttons) and drag sideways: a line
  // shows where the column will land and the column being moved is tinted; letting go drops it there. A drag
  // that heads up or down instead is left alone, so selecting text in the cells still works.
  const startDrag = (e) => {
    const cell = e.target.closest('[data-col]')
    if (e.button !== 0 || !cell || e.target.closest('input, button')) return
    const name = cell.dataset.col
    const startX = e.clientX
    const startY = e.clientY
    const from = table.names.indexOf(name)
    let active = false
    const move = (ev) => {
      if (!active) {
        const dx = Math.abs(ev.clientX - startX)
        const dy = Math.abs(ev.clientY - startY)
        if (Math.max(dx, dy) < 5) return
        if (dy > dx) {
          stop()
          return
        }
        active = true
        window.getSelection()?.removeAllRanges()
        document.body.classList.add('dragging-column')
      }
      const box = wrap.current.getBoundingClientRect()
      // near the edges, keep scrolling so far-away columns can be reached
      if (ev.clientX < box.left + 40) wrap.current.scrollLeft -= 14
      else if (ev.clientX > box.right - 40) wrap.current.scrollLeft += 14
      const rects = table.names.map((n) => heads.current.get(n).getBoundingClientRect())
      let to = 0 // the gap the column would drop into: 0 is before the first column
      rects.forEach((r, i) => {
        if (ev.clientX > r.left + r.width / 2) to = i + 1
      })
      const edge = to === 0 ? rects[0].left : rects[to - 1].right
      const mine = rects[from]
      latest.current = { name, from, to }
      setDrag({
        name,
        to,
        left: mine.left - box.left + wrap.current.scrollLeft,
        width: mine.width,
        line: edge - box.left + wrap.current.scrollLeft,
        height: grid.current.offsetHeight,
      })
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    const up = () => {
      stop()
      document.body.classList.remove('dragging-column')
      if (active && latest.current) {
        const { to } = latest.current
        const index = to > from ? to - 1 : to // taking the column out shifts everything after it left by one
        if (index !== from) actions.moveTo(name, index)
      }
      latest.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <div className="data-view">
      <div className="data-bar">
        <button
          className="btn small"
          aria-expanded={adding}
          title="Add a column computed from a formula of the others"
          onClick={() => setAdding((a) => !a)}
        >
          + Add column
        </button>
        <button className="btn small" title="Save the table, with your edits, as a CSV file" onClick={actions.download}>
          Download CSV
        </button>
        {edited && (
          <button
            className="btn small"
            title="Throw away every edit and show the file as it was loaded"
            onClick={actions.reset}
          >
            Reset edits
          </button>
        )}
        <span className="muted data-note">
          {edited ? 'Edited — download to keep your changes' : 'Rename, drag to reorder, remove, or add a column'}
        </span>
        <TableSettings view={view} onChange={onView} />
      </div>
      {adding && <AddColumn table={table} actions={actions} onClose={() => setAdding(false)} />}
      {message && <div className="data-error">{message}</div>}
      <div className={wrapClass(view)} ref={wrap}>
        <table ref={grid} onPointerDown={startDrag}>
          <thead>
            <tr>
              {view.lineNumbers && <th className="rownum">#</th>}
              {table.names.map((n, k) => (
                <th
                  key={n}
                  ref={(el) => (el ? heads.current.set(n, el) : heads.current.delete(n))}
                  data-col={n}
                  className={drag?.name === n ? 'column-head moving' : 'column-head'}
                >
                  <div className="th-cell">
                    <ColumnName name={n} onRename={actions.rename} onMove={(dir) => actions.moveTo(n, k + dir)} />
                    <button
                      className="th-remove"
                      disabled={last === 0}
                      title="Remove this column"
                      aria-label={`Remove ${n}`}
                      onClick={() => actions.remove(n)}
                    >
                      ✕
                    </button>
                  </div>
                </th>
              ))}
              <th className="fill" />
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, i) => (
              <tr key={i}>
                {view.lineNumbers && <td className="rownum">{i}</td>}
                {table.names.map((n) => (
                  <td key={n} data-col={n}>
                    {fmtCell(table.cols[n], i)}
                  </td>
                ))}
                <td className="fill" />
              </tr>
            ))}
          </tbody>
        </table>
        {table.n > ROW_LIMIT && (
          <p className="muted pad">
            Showing the first {ROW_LIMIT.toLocaleString()} of {table.n.toLocaleString()} rows (a download has all of them).
          </p>
        )}
        {drag && (
          <>
            <div className="drag-band" style={{ left: drag.left, width: drag.width, height: drag.height }} />
            <div className="drop-line" style={{ left: drag.line, height: drag.height }} />
          </>
        )}
      </div>
    </div>
  )
}

const HEADERS = [
  ['column', 'Column'],
  ['type', 'Type'],
  ['count', 'Count'],
  ['missing', 'Missing'],
  ['mean', 'Mean'],
  ['std', 'Std'],
  ['min', 'Min'],
  ['q25', '25%'],
  ['q50', '50%'],
  ['q75', '75%'],
  ['max', 'Max'],
  ['unique', 'Unique'],
]

export function StatsTable({ table, view, onView }) {
  const rows = useMemo(() => describe(table), [table])
  return (
    <div className="data-view">
      <div className="data-bar">
        <span className="muted data-note">Summary of every column</span>
        <TableSettings view={view} onChange={onView} lineNumbers={false} />
      </div>
      <div className={wrapClass(view)}>
        <table>
          <thead>
            <tr>
              {HEADERS.map(([, h]) => (
                <th key={h}>{h}</th>
              ))}
              <th className="fill" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.column}>
                {HEADERS.map(([k]) => (
                  <td key={k} className={k === 'column' ? 'strong' : ''}>
                    {r[k]}
                  </td>
                ))}
                <td className="fill" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
