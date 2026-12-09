// How the Data and Stats tables look: which lines and stripes are drawn. Remembered between visits.

export const TABLE_VIEW_KEY = 'csv-explorer-table-view'

export const DEFAULT_TABLE_VIEW = { rowLines: true, colLines: false, stripes: true, lineNumbers: true }

/** The saved settings (text from storage), with anything missing or not a true/false taken from the defaults. */
export function parseTableView(text) {
  let saved = {}
  try {
    const parsed = JSON.parse(text ?? '{}')
    if (parsed && typeof parsed === 'object') saved = parsed
  } catch {
    // unreadable: use the defaults
  }
  const view = { ...DEFAULT_TABLE_VIEW }
  for (const key of Object.keys(view)) if (typeof saved[key] === 'boolean') view[key] = saved[key]
  return view
}
