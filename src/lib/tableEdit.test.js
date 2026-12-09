import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'
import { DEFAULT_OPTS, INDEX, NONE } from './types'
import {
  addFormulaColumn,
  dropFromOpts,
  editedFileName,
  moveColumnTo,
  removeColumn,
  renameColumn,
  renameInOpts,
  toCsv,
  uniqueName,
} from './tableEdit'

const table = parseCsv(
  ['time_s,chamber psi,tank_psi,phase,stamp', '0,10,100,a,2026-01-01 00:00:00', '1,20.5,90,"b, c",2026-01-01 00:00:01.250', '2,,80,a,2026-01-01 00:00:02'].join('\n'),
  'run.csv',
)

describe('renaming, removing and moving columns', () => {
  it('renames a column in place, keeping its values and position', () => {
    const t = renameColumn(table, 'tank_psi', 'tank')
    expect(t.names).toEqual(['time_s', 'chamber psi', 'tank', 'phase', 'stamp'])
    expect(t.cols.tank).toBe(table.cols.tank_psi)
    expect(t.cols.tank_psi).toBeUndefined()
    expect(table.names).toContain('tank_psi') // the original is untouched
  })
  it('refuses empty and duplicate names, and ignores a rename to the same name', () => {
    expect(() => renameColumn(table, 'tank_psi', '  ')).toThrow(/needs a name/)
    expect(() => renameColumn(table, 'tank_psi', 'phase')).toThrow(/already a column called 'phase'/)
    expect(renameColumn(table, 'tank_psi', 'tank_psi')).toBe(table)
  })
  it('removes a column', () => {
    const t = removeColumn(table, 'phase')
    expect(t.names).toEqual(['time_s', 'chamber psi', 'tank_psi', 'stamp'])
    expect(t.cols.phase).toBeUndefined()
  })
  it('moves a column to a position and leaves the others in order', () => {
    expect(moveColumnTo(table, 'tank_psi', 0).names).toEqual(['tank_psi', 'time_s', 'chamber psi', 'phase', 'stamp'])
    expect(moveColumnTo(table, 'time_s', 3).names).toEqual(['chamber psi', 'tank_psi', 'phase', 'time_s', 'stamp'])
    expect(moveColumnTo(table, 'time_s', 4).names).toEqual(['chamber psi', 'tank_psi', 'phase', 'stamp', 'time_s'])
    expect(moveColumnTo(table, 'phase', 2).names).toEqual(['time_s', 'chamber psi', 'phase', 'tank_psi', 'stamp'])
  })
  it('keeps a column where it is for the same position, and clamps and ignores bad requests', () => {
    expect(moveColumnTo(table, 'tank_psi', 2)).toBe(table)
    expect(moveColumnTo(table, 'time_s', -5)).toBe(table)
    expect(moveColumnTo(table, 'stamp', 99)).toBe(table)
    expect(moveColumnTo(table, 'nope', 1)).toBe(table)
    expect(moveColumnTo(table, 'time_s', 99).names.at(-1)).toBe('time_s')
  })
  it('picks unused names', () => {
    expect(uniqueName(table, 'new')).toBe('new')
    expect(uniqueName(table, 'phase')).toBe('phase_2')
    expect(uniqueName(table, '   ')).toBe('column')
  })
})

describe('adding a column from a formula', () => {
  it('stores the computed values as a numeric column at the end', () => {
    const { table: t, name } = addFormulaColumn(table, 'ratio', 'tank_psi / [chamber psi]')
    expect(name).toBe('ratio')
    expect(t.names[t.names.length - 1]).toBe('ratio')
    expect(t.cols.ratio.kind).toBe('num')
    expect(t.cols.ratio.values[0]).toBe(10)
    expect(Number.isNaN(t.cols.ratio.values[2])).toBe(true) // the blank cell
  })
  it('reports a bad formula or a bad name instead of adding anything', () => {
    expect(() => addFormulaColumn(table, 'x', 'nope + 1')).toThrow(/Unknown column/)
    expect(() => addFormulaColumn(table, 'phase', 'time_s')).toThrow(/already a column/)
    expect(() => addFormulaColumn(table, '', 'time_s')).toThrow(/needs a name/)
  })
})

describe('keeping plot options pointing at the right columns', () => {
  const opts = {
    ...DEFAULT_OPTS,
    x: 'time_s',
    colorBy: 'tank_psi',
    xExpr: 'time_s * 2',
    colorExpr: 'TANK_PSI * 3',
    traces: [
      { col: 'tank_psi', side: 'L', expr: '', xcol: 'time_s' },
      { col: 'ƒ custom formula…', side: 'L', expr: 'tank_psi - 1', xcol: 'ƒ custom formula…', xexpr: 'TIME_S / 2' },
    ],
  }
  it('follows a rename through picks and formulas', () => {
    const o = renameInOpts(opts, 'tank_psi', 'tank')
    expect(o.colorBy).toBe('tank')
    expect(o.traces[0].col).toBe('tank')
    expect(o.traces[1].expr).toBe('tank - 1')
    expect(o.colorExpr).toBe('tank * 3')
    const t = renameInOpts(opts, 'time_s', 't')
    expect([t.x, t.xExpr, t.traces[0].xcol, t.traces[1].xexpr]).toEqual(['t', 't * 2', 't', 't / 2'])
  })
  it('falls back to defaults when a column is removed', () => {
    const o = dropFromOpts(opts, 'time_s')
    expect(o.x).toBe(INDEX)
    expect(o.traces[0].xcol).toBe('')
    expect(dropFromOpts(opts, 'tank_psi').traces[0].col).toBe(NONE)
    expect(dropFromOpts(opts, 'tank_psi').colorBy).toBe(NONE)
  })
})

describe('saving as CSV', () => {
  it('writes a header and every row, quoting where needed and keeping times and gaps', () => {
    expect(toCsv(table)).toBe(
      [
        'time_s,chamber psi,tank_psi,phase,stamp',
        '0,10,100,a,2026-01-01 00:00:00',
        '1,20.5,90,"b, c",2026-01-01 00:00:01.250',
        '2,,80,a,2026-01-01 00:00:02',
        '',
      ].join('\n'),
    )
  })
  it('round-trips through the parser, including edits', () => {
    const edited = addFormulaColumn(renameColumn(table, 'tank_psi', 'tank'), 'double', 'tank * 2').table
    const back = parseCsv(toCsv(edited), 'x.csv')
    expect(back.names).toEqual(edited.names)
    expect(Array.from(back.cols.double.values)).toEqual([200, 180, 160])
    expect(back.cols.phase.values).toEqual(['a', 'b, c', 'a'])
    expect(back.cols.stamp.kind).toBe('time')
  })
  it('names the download after the original file', () => {
    expect(editedFileName('run.csv')).toBe('run_edited.csv')
    expect(editedFileName('data.v2.tsv')).toBe('data.v2_edited.tsv')
    expect(editedFileName('noext')).toBe('noext_edited.csv')
  })
})
