// Small browser helpers shared by the app and its components.

/** Whether a keystroke is meant for a text box or drop-down (and so must never trigger a shortcut). */
export const typingTarget = (t) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))

/** Offer a Blob to the user as a file download. */
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Storage can be blocked (private windows, strict settings): then nothing is remembered, and that is all.

export function readStored(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key, text) {
  try {
    localStorage.setItem(key, text)
  } catch {
    // not remembered
  }
}
