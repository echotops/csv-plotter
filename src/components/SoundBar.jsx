import { useEffect, useState, useSyncExternalStore } from 'react'
import { fmtNum, fmtTime } from '../lib/data'

const speedText = (v) => `${Number(v.toPrecision(2))}×`

/** The player under the plot: play / pause, which trace, how fast, and where it is. */
export function SoundBar({ player, sound, track, onTrack }) {
  const state = useSyncExternalStore(player.subscribe, player.snapshot)
  const [now, setNow] = useState(0)

  // while playing, follow the position every frame
  useEffect(() => {
    if (!state.playing) return
    let frame = requestAnimationFrame(function tick() {
      setNow(player.position())
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [player, state.playing])

  const at = state.playing ? now : state.cursor
  return (
    <div className="sound-bar">
      <button
        className="btn small play"
        title={state.playing ? 'Pause' : 'Play from the scrubber (X is taken to be seconds)'}
        onClick={() => player.toggle()}
      >
        <svg viewBox="0 0 12 12" width="11" height="11" fill="currentColor" aria-hidden="true">
          {state.playing ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2 1l9 5-9 5z" />}
        </svg>
        {state.playing ? 'Pause' : 'Play'}
      </button>
      {sound.traces.length > 1 && (
        <select className="sound-trace" aria-label="Trace to play" value={track} onChange={(e) => onTrack(Number(e.target.value))}>
          {sound.traces.map((t, i) => (
            <option key={i} value={i}>
              {t.name}
            </option>
          ))}
        </select>
      )}
      <label className="speed" title="Playback speed (faster is also higher pitched). Double-click for 1×.">
        <span className="muted">Speed</span>
        <input
          type="range"
          min={-1}
          max={2}
          step={0.01}
          value={Math.log10(state.speed)}
          aria-valuetext={speedText(state.speed)}
          onChange={(e) => player.setSpeed(Number((10 ** Number(e.target.value)).toPrecision(2)))}
          onDoubleClick={() => player.setSpeed(1)}
        />
        <span className="speed-value">{speedText(state.speed)}</span>
      </label>
      <span className="muted sound-readout">
        {sound.unit === 1000 ? fmtTime(Math.round(at)) : `${at.toFixed(3)} s`}
        {state.band && ` · ${fmtNum(Number(state.band[0].toPrecision(3)))}–${fmtNum(Number(state.band[1].toPrecision(3)))} Hz`}
      </span>
      {state.error && <span className="sound-error">{state.error}</span>}
    </div>
  )
}
