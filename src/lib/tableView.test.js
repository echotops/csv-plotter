import { describe, expect, it } from 'vitest'
import { DEFAULT_TABLE_VIEW, parseTableView } from './tableView'

describe('parseTableView', () => {
  it('uses the defaults when nothing usable was saved', () => {
    expect(parseTableView(null)).toEqual(DEFAULT_TABLE_VIEW)
    expect(parseTableView('not json')).toEqual(DEFAULT_TABLE_VIEW)
    expect(parseTableView('42')).toEqual(DEFAULT_TABLE_VIEW)
  })
  it('takes saved booleans and ignores everything else', () => {
    expect(parseTableView('{"colLines":true,"stripes":false,"lineNumbers":"no","extra":1}')).toEqual({
      rowLines: true,
      colLines: true,
      stripes: false,
      lineNumbers: true,
    })
  })
})
