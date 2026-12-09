import { useEffect, useRef, useState } from 'react'

export function useDebounced(value, ms) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

/** While `open`, call `close` on a press outside the element `ref` points at, or on Escape. */
export function useDismiss(ref, open, close) {
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })
  useEffect(() => {
    if (!open) return
    const away = (e) => {
      if (!ref.current?.contains(e.target)) latest.current()
    }
    const key = (e) => e.key === 'Escape' && latest.current()
    document.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
    }
  }, [ref, open])
}
