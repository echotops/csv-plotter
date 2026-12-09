import { useEffect, useMemo, useRef, useState } from 'react'
import { chartFromFigure } from '../plot/chart'
import { SoundPlayer } from '../plot/player'
import { CanvasPlot } from './CanvasPlot'
import { SoundBar } from './SoundBar'

/**
 * The plot plus a slim bar above it: chips for anything quietly altering the data (filter, normalization,
 * log axes, limits — click to remove) and the view controls. When a combination can't be drawn, the last
 * good plot stays on screen dimmed under a banner instead of vanishing, so a half-typed formula doesn't make
 * the whole view flicker blank. On time-based plots a Sound button adds a player that turns a trace into audio.
 */
export function PlotView({ figure, visible, chips, onChip }) {
  const failed = Boolean(figure.message) || !figure.data.length
  const [good, setGood] = useState(null)
  if (!failed && good !== figure) setGood(figure)
  const shown = failed ? good : figure

  const chart = useMemo(() => (shown ? chartFromFigure(shown) : null), [shown])
  const zoomable = chart && chart.kind !== 'matrix' // the scatter matrix has nothing to zoom or pan
  const [mode, setMode] = useState('zoom')
  const view = useRef(null)

  const [soundOn, setSoundOn] = useState(false)
  const [player] = useState(() => new SoundPlayer())
  const [track, setTrack] = useState(0)
  const sound = chart?.sound ?? null
  const playing = soundOn && sound
  const chosen = sound ? Math.min(track, sound.traces.length - 1) : 0
  const source = sound?.traces[chosen]
  useEffect(() => {
    if (playing && source) player.setSource({ ...source, unit: sound.unit })
  }, [player, playing, source, sound])
  // never play something that isn't on screen
  useEffect(() => {
    if (!playing || !visible) player.pause()
  }, [player, playing, visible])
  useEffect(() => () => player.dispose(), [player])

  return (
    <div className={failed && shown ? 'plot-wrap stale' : 'plot-wrap'}>
      <div className="plot-bar">
        {chips.map((c) => (
          <button key={c.key} className="chip" title="Click to remove" onClick={() => onChip(c)}>
            {c.text} <span aria-hidden="true">×</span>
          </button>
        ))}
        <span className="plot-tools">
          {sound && (
            <button
              className={soundOn ? 'btn small on' : 'btn small'}
              aria-pressed={soundOn}
              title="Play a trace as sound (X is taken to be seconds)"
              onClick={() => setSoundOn((s) => !s)}
            >
              Sound
            </button>
          )}
          {zoomable && (
            <span className="seg" role="group" aria-label="Drag action">
              {[
                ['zoom', 'Zoom', 'Drag a box to zoom in (hold Shift to pan)'],
                ['pan', 'Pan', 'Drag to move the view'],
              ].map(([id, text, tip]) => (
                <button
                  key={id}
                  className={mode === id ? 'btn small on' : 'btn small'}
                  aria-pressed={mode === id}
                  title={tip}
                  onClick={() => setMode(id)}
                >
                  {text}
                </button>
              ))}
            </span>
          )}
          {chart && (
            <button
              className="btn small"
              title="Save the plot as a PNG image"
              onClick={() => view.current?.exportPng()}
            >
              PNG
            </button>
          )}
          {zoomable && (
            <button
              className="btn small"
              title="Back to the full data range (double-clicking the plot does the same)"
              onClick={() => view.current?.reset()}
            >
              Reset zoom
            </button>
          )}
        </span>
      </div>
      <div className="plot-area">
        {chart && <CanvasPlot ref={view} chart={chart} mode={mode} active={visible} sound={playing ? player : null} />}
        {figure.message && <div className="plot-message">{figure.message}</div>}
      </div>
      {playing && <SoundBar player={player} sound={sound} track={chosen} onTrack={setTrack} />}
    </div>
  )
}
