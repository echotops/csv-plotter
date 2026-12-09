import { Fragment, useState } from 'react'
import { appliesTo, OPTION_KINDS } from '../lib/applies'
import { asRef } from '../lib/autocomplete'
import { FormulaInput } from './FormulaInput'
import { normalizeColor } from '../lib/color'
import { numericNames, valueNames } from '../lib/data'
import { moveItem } from '../lib/list'
import { checkExpression, FUNCTION_NAMES } from '../lib/expression'
import { SPECTRUM_SCALES, WINDOWS } from '../lib/fft'
import { FILTER_NAMES, FILTERS } from '../lib/filters'
import { colorwayFor } from '../plot/theme'
import {
  AXIS2_KINDS,
  COLORMAPS,
  CUSTOM,
  HINTS,
  INDEX,
  KINDS,
  MAX_TRACES,
  NONE,
  NORMS,
  SPECTRAL_KINDS,
  XY_KINDS,
} from '../lib/types'

const Field = ({ label, children }) => (
  <label className="field">
    <span>{label}</span>
    {children}
  </label>
)

function NumInput({ value, onChange, min, max, step, disabled }) {
  const [text, setText] = useState(String(value))
  const [seen, setSeen] = useState(value)

  // The value can also change from outside (e.g. picking a filter resets its parameters), and the box
  // has to follow. Done while rendering rather than in an effect so the stale text never gets painted.
  if (value !== seen) {
    setSeen(value)
    if (Number(text) !== value) setText(String(value))
  }

  return (
    <input
      type="number"
      value={text}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value)
        const v = e.target.valueAsNumber
        if (Number.isFinite(v)) onChange(v)
      }}
    />
  )
}

const TextInput = ({ value, onChange, placeholder }) => (
  <input type="text" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
)

// A native color picker (like vector-fields) plus a box to type an exact value into. The box takes hex
// ("#2ca02c", "2ca02c", "#2c0") or rgb ("rgb(44, 160, 44)", "44,160,44"); clearing it goes back to the
// palette color the trace started with. `value` is '' when the trace is on its default color.
function ColorInput({ value, fallback, onChange }) {
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)

  // Follow outside changes (the picker, a reset, switching files) — but leave the box alone when it already
  // describes this color, otherwise typing "rgb(44, 160, 4" would be rewritten to hex mid-keystroke.
  if (value !== seen) {
    setSeen(value)
    if ((normalizeColor(text) ?? '') !== value) setText(value)
  }

  return (
    <>
      <input
        type="color"
        className="color-picker"
        value={normalizeColor(value) ?? fallback}
        title="Pick a color"
        onChange={(e) => onChange(e.target.value)}
      />
      <input
        type="text"
        className="color-text"
        value={text}
        placeholder={fallback}
        spellCheck={false}
        title="Type a hex or rgb color, like #2ca02c or 44,160,44. Clear it to reset."
        onChange={(e) => {
          setText(e.target.value)
          const hex = normalizeColor(e.target.value)
          if (hex) onChange(hex)
          else if (e.target.value.trim() === '') onChange('')
        }}
        onBlur={() => setText(value)}
      />
    </>
  )
}

function nextTraceColumn(opts, table) {
  if (!table) return NONE
  const used = new Set([...opts.traces.map((t) => t.col), opts.x])
  return numericNames(table).find((c) => !used.has(c)) ?? NONE
}

function FormulaHelp() {
  return (
    <details className="help">
      <summary>Formula help</summary>
      <p>
        A formula is computed for every row. Use column names (case doesn't matter) with{' '}
        <code>+ - * / % ^</code> and parentheses — e.g. <code>chamber_psi - tank_psi</code>,{' '}
        <code>TIME_MS * 1e-3</code> or <code>sin(2*pi*time_s)</code>.
      </p>
      <p>
        Wrap names containing spaces or punctuation in brackets: <code>[sensor A] / [pressure (psi)]</code>.
        <br />
        <code>index</code> is the row number; <code>pi</code> and <code>e</code> are constants. A date column
        counts as milliseconds since 1970.
      </p>
      <p>Functions: {FUNCTION_NAMES.join(', ')}</p>
    </details>
  )
}

// A titled group of controls; the small caps heading is what breaks a long panel into scannable chunks.
const Section = ({ title, children }) => (
  <section className="section">
    <h3>{title}</h3>
    {children}
  </section>
)

// Saves a formula's values as a real column of the table (shown in the Data tab, included when it is downloaded).
function AddColumnButton({ expr, table, onAdd }) {
  const ok = expr.trim() !== '' && !checkExpression(table, expr)
  return (
    <button
      className="btn small add-col"
      disabled={!ok}
      title="Save this formula's values as a new column of the table (see the Data tab), and use that column here"
      onClick={onAdd}
    >
      + Add as column
    </button>
  )
}

// One trace: a compact row (drag handle, show/hide swatch, column, axis, expand, remove) and, when expanded,
// the color controls. A formula box always shows under a formula trace, since that's the thing being edited.
function TraceRow({
  t,
  i,
  n,
  color,
  fallback,
  names,
  xNames,
  xOn,
  axisOn,
  table,
  placeholder,
  addColumn,
  drag,
  onChange,
  onRemove,
  onMove,
}) {
  const open = Boolean(t.open)
  return (
    <div
      className={['trace', t.hidden && 'is-hidden', drag.over === i && 'drop-here'].filter(Boolean).join(' ')}
      onDragOver={(e) => {
        if (drag.from === null) return
        e.preventDefault()
        drag.setOver(i)
      }}
      onDrop={(e) => {
        e.preventDefault()
        if (drag.from !== null) onMove(drag.from, i)
        drag.end()
      }}
    >
      <div className="trace-row">
        <button
          className="grip"
          draggable
          title="Drag to reorder (or focus and press Alt+↑ / Alt+↓)"
          aria-label={`Reorder trace ${i + 1}`}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', String(i))
            e.dataTransfer.setDragImage(e.currentTarget.closest('.trace'), 12, 12)
            drag.start(i)
          }}
          onDragEnd={drag.end}
          onKeyDown={(e) => {
            if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
            e.preventDefault()
            onMove(i, i + (e.key === 'ArrowUp' ? -1 : 1))
          }}
        >
          ⠿
        </button>
        <button
          className="swatch"
          style={{ '--swatch': color }}
          aria-pressed={!t.hidden}
          title={t.hidden ? 'Hidden — click to show this trace' : 'Click to hide this trace'}
          onClick={() => onChange({ hidden: !t.hidden })}
        />
        <select value={t.col} onChange={(e) => onChange({ col: e.target.value })}>
          {[NONE, ...names, CUSTOM].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button
          className="btn small axis-btn"
          disabled={!axisOn}
          title={
            t.side === 'L'
              ? 'On the left axis — click for the right axis'
              : 'On the right axis — click for the left axis'
          }
          onClick={() => onChange({ side: t.side === 'L' ? 'R' : 'L' })}
        >
          {t.side}
        </button>
        <button
          className={open ? 'btn small icon open' : 'btn small icon'}
          aria-expanded={open}
          title="Name and color"
          onClick={() => onChange({ open: !open })}
        >
          ▾
        </button>
        <button className="btn small icon" disabled={n <= 1} title="Remove trace" onClick={onRemove}>
          −
        </button>
      </div>
      {open && (
        <div className="trace-more">
          <label className="trace-more-row">
            <span className="muted">Name</span>
            <input
              type="text"
              className="trace-name"
              value={t.name ?? ''}
              placeholder={t.col === CUSTOM ? t.expr.trim() || 'legend name' : t.col}
              title="Legend name for this trace. Clear it to go back to the column name."
              onChange={(e) => onChange({ name: e.target.value })}
            />
          </label>
          <div className="trace-more-row">
            <span className="muted">Color</span>
            <ColorInput value={t.color} fallback={fallback} onChange={(c) => onChange({ color: c })} />
          </div>
          <label className="trace-more-row">
            <span className="muted">X axis</span>
            <select
              className="trace-xcol"
              value={t.xcol || ''}
              disabled={!xOn}
              title={
                xOn
                  ? "An X column of this trace's own, for data taken on a different timescale. The axis itself still follows the main X axis."
                  : 'Only line-style plots (not bars or distributions) can give a trace its own X column'
              }
              onChange={(e) => onChange({ xcol: e.target.value })}
            >
              <option value="">Main X axis</option>
              {[INDEX, ...xNames, CUSTOM].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {t.xcol === CUSTOM && (
            <div className="trace-xformula">
              <FormulaInput
                value={t.xexpr ?? ''}
                onChange={(xexpr) => onChange({ xexpr })}
                table={table}
                placeholder="e.g. time2_s + 0.5"
              />
              <AddColumnButton
                expr={t.xexpr ?? ''}
                table={table}
                onAdd={() => {
                  const name = addColumn(t.xexpr)
                  if (name) onChange({ xcol: name, xexpr: '' })
                }}
              />
            </div>
          )}
        </div>
      )}
      {t.col === CUSTOM && (
        <div className="trace-formula">
          <FormulaInput
            value={t.expr}
            onChange={(expr) => onChange({ expr })}
            table={table}
            placeholder={placeholder}
          />
          <AddColumnButton
            expr={t.expr}
            table={table}
            onAdd={() => {
              const name = addColumn(t.expr)
              if (name) onChange({ col: name, expr: '' })
            }}
          />
        </div>
      )}
    </div>
  )
}

export function PlotPanel({ opts, table, patch, addColumn }) {
  const [dragFrom, setDragFrom] = useState(null)
  const [dragOver, setDragOver] = useState(null)
  const names = table?.names ?? []
  const numeric = numericNames(table)
  const xNames = valueNames(table)
  const xOn = XY_KINDS.includes(opts.kind) && opts.kind !== 'Bar'
  const setTrace = (i, p) => patch({ traces: opts.traces.map((t, k) => (k === i ? { ...t, ...p } : t)) })
  const axisOn = AXIS2_KINDS.includes(opts.kind)
  const n = opts.traces.length
  const colorway = colorwayFor(opts.theme)

  // Reordering changes which palette slot a trace sits in, which would recolor it — so every trace keeps
  // the color it is showing now (clearing a color box still resets it to the palette).
  const reorder = (from, to) => {
    if (from === to) return
    const baked = opts.traces.map((t, k) => ({ ...t, color: t.color || colorway[k % colorway.length] }))
    patch({ traces: moveItem(baked, from, to) })
  }
  const drag = {
    from: dragFrom,
    over: dragOver,
    start: setDragFrom,
    setOver: setDragOver,
    end: () => {
      setDragFrom(null)
      setDragOver(null)
    },
  }

  // Example text built from the file's own columns (skipping whichever one is already the X axis).
  const examples = numeric.filter((c) => c !== opts.x)
  const xPlaceholder = `e.g. ${asRef(numeric[0] ?? 'col1')} * 1e-3`
  const yPlaceholder = `e.g. ${asRef(examples[0] ?? 'col1')} - ${asRef(examples[1] ?? 'col2')}`
  const anyFormula =
    opts.x === CUSTOM || opts.colorBy === CUSTOM || opts.traces.some((t) => t.col === CUSTOM || t.xcol === CUSTOM)

  return (
    <div className="panel">
      <Section title="Plot">
        <Field label="Plot type">
          <select value={opts.kind} onChange={(e) => patch({ kind: e.target.value })}>
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
        <p className="muted hint">{HINTS[opts.kind]}</p>

        <Field label="X axis">
          <select
            value={opts.x}
            onChange={(e) => patch({ x: e.target.value })}
            disabled={
              !(XY_KINDS.includes(opts.kind) || SPECTRAL_KINDS.includes(opts.kind) || opts.kind === '2D histogram')
            }
          >
            {[INDEX, ...names, CUSTOM].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        {opts.x === CUSTOM && (
          <div className="trace-formula">
            <FormulaInput
              value={opts.xExpr}
              onChange={(xExpr) => patch({ xExpr })}
              table={table}
              placeholder={xPlaceholder}
            />
            <AddColumnButton
              expr={opts.xExpr}
              table={table}
              onAdd={() => {
                const name = addColumn(opts.xExpr)
                if (name) patch({ x: name, xExpr: '' })
              }}
            />
          </div>
        )}
      </Section>

      <Section title="Traces (Y)">
        <div className="trace-head">
          <span className="muted">
            {n}/{MAX_TRACES} · click a swatch to show/hide
          </span>
          <button
            className="btn small"
            disabled={n >= MAX_TRACES}
            onClick={() =>
              patch({
                traces: [
                  ...opts.traces,
                  { col: nextTraceColumn(opts, table), side: 'L', expr: '', color: '' },
                ],
              })
            }
          >
            + Add
          </button>
        </div>
        {opts.traces.map((t, i) => (
          <TraceRow
            key={i}
            t={t}
            i={i}
            n={n}
            color={normalizeColor(t.color) ?? colorway[i % colorway.length]}
            fallback={colorway[i % colorway.length]}
            names={names}
            xNames={xNames}
            xOn={xOn}
            addColumn={addColumn}
            axisOn={axisOn}
            table={table}
            placeholder={yPlaceholder}
            drag={drag}
            onChange={(p) => setTrace(i, p)}
            onRemove={() => patch({ traces: opts.traces.filter((_, k) => k !== i) })}
            onMove={reorder}
          />
        ))}
        {anyFormula && <FormulaHelp />}

        <Field label="Color by (scatter)">
          <select
            value={opts.colorBy}
            disabled={opts.kind !== 'Scatter'}
            onChange={(e) => patch({ colorBy: e.target.value })}
          >
            {[NONE, ...numeric, CUSTOM].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        {opts.colorBy === CUSTOM && (
          <div className="trace-formula">
            <FormulaInput
              value={opts.colorExpr ?? ''}
              onChange={(colorExpr) => patch({ colorExpr })}
              table={table}
              placeholder={yPlaceholder}
            />
            <AddColumnButton
              expr={opts.colorExpr ?? ''}
              table={table}
              onAdd={() => {
                const name = addColumn(opts.colorExpr)
                if (name) patch({ colorBy: name, colorExpr: '' })
              }}
            />
          </div>
        )}
        {opts.colorBy !== NONE && (
          <Field label="Color bar name">
            <TextInput
              value={opts.colorName ?? ''}
              onChange={(colorName) => patch({ colorName })}
              placeholder={opts.colorBy === CUSTOM ? ((opts.colorExpr ?? '').trim() || 'color bar title') : opts.colorBy}
            />
          </Field>
        )}
      </Section>
    </div>
  )
}

// "used by" for a setting the current plot ignores: those plot types, in the Plot type menu's order, as buttons
// that switch to them
function UsedBy({ kinds, onPick }) {
  return KINDS.filter((k) => kinds.includes(k)).map((k) => (
    <button key={k} className="kind-link" title={`Switch the plot type to ${k}`} onClick={() => onPick(k)}>
      {k}
    </button>
  ))
}

/**
 * A panel of settings that shows only the ones the current plot type uses. The rest are listed, folded away at
 * the bottom, with where they do apply.
 *
 * `sections` is [{ title, className, items: [{ key, label, node }] }], `key` naming a row of the applies table.
 */
function OptionPanel({ opts, patch, sections }) {
  const unused = []
  const shown = sections.map((section) => {
    const live = section.items.filter((item) => appliesTo(item.key, opts))
    for (const item of section.items) {
      if (live.includes(item) || item.label.endsWith(' help')) continue
      // settings used by the same plots share one line
      const kinds = OPTION_KINDS[item.key]
      const row = unused.find((u) => u.id === `${section.title}|${kinds}`)
      if (row) row.labels.push(item.label)
      else unused.push({ id: `${section.title}|${kinds}`, kinds, labels: [item.label], key: item.key })
    }
    if (!live.length) return null
    return (
      <Section key={section.title} title={section.title}>
        <div className={section.className ?? 'section-body'}>
          {live.map((item) => (
            <Fragment key={item.label}>{item.node}</Fragment>
          ))}
        </div>
      </Section>
    )
  })
  const count = unused.reduce((n, u) => n + u.labels.length, 0)
  return (
    <div className="panel">
      <p className="muted hint">
        {shown.some(Boolean) ? 'Settings used by ' : 'None of these settings apply to '}
        <strong>{opts.kind}</strong> plots.
      </p>
      {shown}
      {count > 0 && (
        <details className="unused">
          <summary>
            Not used by this plot <span className="unused-count">{count}</span>
          </summary>
          {unused.map((u) => (
            <div key={u.id} className="unused-row">
              <span className="unused-name">{u.labels.join(', ')}</span>
              <span className="unused-kinds">
                {/* the one setting that depends on more than the plot type */}
                {u.key === 'legend' && opts.kind === 'Scatter' ? (
                  'replaced by the color bar while “Color by” is set'
                ) : (
                  <UsedBy kinds={u.kinds} onPick={(kind) => patch({ kind })} />
                )}
              </span>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

export function StylePanel({ opts, patch }) {
  const needsColorBy = opts.kind === 'Scatter' && opts.colorBy === NONE
  const check = (key, label) => ({
    key,
    label,
    node: (
      <label className="check">
        <input type="checkbox" checked={opts[key]} onChange={(e) => patch({ [key]: e.target.checked })} />
        {label}
      </label>
    ),
  })
  const number = (key, label, props) => ({
    key,
    label,
    node: (
      <label className="grid2">
        <span>{label}</span>
        <NumInput value={opts[key]} onChange={(v) => patch({ [key]: v })} {...props} />
      </label>
    ),
  })
  const text = (key, label, placeholder) => ({
    key,
    label,
    node: (
      <Field label={label}>
        <TextInput value={opts[key]} onChange={(v) => patch({ [key]: v })} placeholder={placeholder} />
      </Field>
    ),
  })
  const limits = (key, axis) => {
    const box = (i) => (
      <input
        type="text"
        aria-label={`${axis} axis ${i ? 'maximum' : 'minimum'}`}
        value={opts[key][i]}
        placeholder="auto"
        onChange={(e) => patch({ [key]: i === 0 ? [e.target.value, opts[key][1]] : [opts[key][0], e.target.value] })}
      />
    )
    return {
      key,
      label: `${axis} limits`,
      node: (
        <div className="limits">
          <span>{axis}</span>
          {box(0)}
          <span>to</span>
          {box(1)}
        </div>
      ),
    }
  }

  const sections = [
    {
      title: 'Labels',
      items: [
        text('title', 'Title', 'file name'),
        text('xlabel', 'X label', 'auto'),
        text('ylabel', 'Y label', 'auto'),
        number('titleSize', 'Title size', { min: 6, max: 48, step: 1 }),
        number('labelSize', 'Axis label size', { min: 6, max: 48, step: 1 }),
        {
          key: 'title',
          label: 'LaTeX help',
          node: (
            <p className="muted hint">
              Only what is between dollar signs is typeset as LaTeX, e.g. <code>{'Velocity ($\\frac{m}{s}$)'}</code>;
              the rest keeps the normal font. For the LaTeX font on words, put them inside:{' '}
              <code>{'$\\text{words}$'}</code>. The first use loads MathJax from the internet.
            </p>
          ),
        },
      ],
    },
    {
      title: 'Marks',
      items: [
        number('lw', 'Line width', { min: 0.25, max: 10, step: 0.25 }),
        number('ms', 'Marker size', { min: 1, max: 30, step: 1 }),
        number('alpha', 'Opacity', { min: 0.05, max: 1, step: 0.05 }),
        number('bins', 'Bins', { min: 3, max: 500, step: 5 }),
      ],
    },
    {
      title: 'Display',
      className: 'checks',
      items: [
        check('grid', 'Grid'),
        check('legend', 'Legend'),
        check('logx', 'Log X'),
        check('logy', 'Log Y'),
        check('density', 'Density (histogram)'),
      ],
    },
    { title: 'Axis limits (blank = auto)', items: [limits('xlim', 'X'), limits('ylim', 'Y')] },
    {
      title: 'Color',
      items: [
        {
          key: 'cmap',
          label: 'Colormap',
          node: (
            <>
              <Field label="Colormap">
                <select value={opts.cmap} disabled={needsColorBy} onChange={(e) => patch({ cmap: e.target.value })}>
                  {COLORMAPS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <label className="check">
                <input
                  type="checkbox"
                  checked={opts.cmapReverse}
                  disabled={needsColorBy}
                  onChange={(e) => patch({ cmapReverse: e.target.checked })}
                />
                Reverse colormap
              </label>
              {needsColorBy && <p className="muted hint">Choose a “Color by” column on the Plot tab to use these.</p>}
            </>
          ),
        },
      ],
    },
  ]
  return <OptionPanel opts={opts} patch={patch} sections={sections} />
}

export function ProcessPanel({ opts, patch, onFilterChange }) {
  const spec = FILTERS[opts.filter]
  const param = (key, p) =>
    p && (
      <label className="grid2">
        <span>{p.label}</span>
        <NumInput value={opts[key]} min={p.min} max={p.max} step={p.step} onChange={(v) => patch({ [key]: v })} />
      </label>
    )
  const choice = (key, label, values) => ({
    key: 'spectral',
    label,
    node: (
      <Field label={label}>
        <select value={opts[key]} onChange={(e) => patch({ [key]: e.target.value })}>
          {values.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
    ),
  })
  const toggle = (appliesKey, key, label, text, disabled = false) => ({
    key: appliesKey,
    label,
    node: (
      <label className="check">
        <input type="checkbox" checked={opts[key]} disabled={disabled} onChange={(e) => patch({ [key]: e.target.checked })} />
        {text}
      </label>
    ),
  })

  const sections = [
    {
      title: 'Filter',
      items: [
        {
          key: 'filter',
          label: 'Filter / denoise',
          node: (
            <>
              <Field label="Filter / denoise">
                <select value={opts.filter} onChange={(e) => onFilterChange(e.target.value)}>
                  {FILTER_NAMES.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </Field>
              <p className="muted hint">{spec.desc}</p>
              {param('fp1', spec.p1)}
              {param('fp2', spec.p2)}
            </>
          ),
        },
        toggle('showRaw', 'showRaw', 'Show unfiltered data', 'Show unfiltered data faintly underneath', opts.filter === 'None'),
        {
          key: 'filter',
          label: 'Filter help',
          node: (
            <p className="muted hint">
              Filters run on each trace in row order, after normalization
              {SPECTRAL_KINDS.includes(opts.kind) ? ', before the spectrum is computed' : ''}. Blank cells are dropped
              first.
            </p>
          ),
        },
      ],
    },
    {
      title: 'Normalize',
      items: [
        {
          key: 'norm',
          label: 'Normalize',
          node: (
            <Field label="Normalize each series">
              <select value={opts.norm} onChange={(e) => patch({ norm: e.target.value })}>
                {NORMS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          ),
        },
      ],
    },
    {
      title: 'Spectrum',
      items: [
        choice('fftWindow', 'Window', WINDOWS),
        choice('fftScale', 'Scale', SPECTRUM_SCALES),
        toggle('spectral', 'fftDetrend', 'Remove average', 'Remove the average first (no tall spike at 0)'),
        toggle('welch', 'fftWelch', 'Welch averaging', 'Average overlapping segments (Welch; smoother)'),
        {
          key: 'spectral',
          label: 'Segment length',
          node: (
            <label className="grid2">
              <span>Segment length</span>
              <NumInput value={opts.fftSeg} min={16} max={65536} step={256} onChange={(fftSeg) => patch({ fftSeg })} />
            </label>
          ),
        },
        {
          key: 'spectral',
          label: 'Sample rate',
          node: (
            <label className="grid2">
              <span>Sample rate</span>
              <TextInput value={opts.fftFs} onChange={(fftFs) => patch({ fftFs })} placeholder="from X axis" />
            </label>
          ),
        },
        {
          key: 'spectral',
          label: 'Spectrum help',
          node: (
            <p className="muted hint">
              Segment length is the Spectrogram's window (and the Welch segment), rounded down to a power of two.
              Leave the sample rate blank to measure it from the X axis (cycles per X unit, Hz when X is in seconds);
              type one in Hz to override. Gaps are dropped, so the samples should be evenly spaced.
            </p>
          ),
        },
      ],
    },
    {
      title: 'Performance',
      items: [
        {
          key: 'maxPts',
          label: 'Max plotted points',
          node: (
            <>
              <Field label="Max plotted points per series">
                <NumInput value={opts.maxPts} min={1000} max={5000000} step={10000} onChange={(maxPts) => patch({ maxPts })} />
              </Field>
              <p className="muted hint">
                Longer series are decimated for drawing (min/max per bucket, so spikes survive). Statistics and filters
                always use every sample.
              </p>
            </>
          ),
        },
      ],
    },
  ]
  return <OptionPanel opts={opts} patch={patch} sections={sections} />
}
