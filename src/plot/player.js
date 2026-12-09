import { renderAudio, sampleRateOf } from '../lib/audio'

/**
 * Plays one trace of a plot as sound and keeps track of where the scrubber is. Positions are in the plot's x
 * units. Playback stays inside the "window" (what the plot shows); a spectrogram also has a frequency "band",
 * which starts as the window's bottom and top and can be narrowed to isolate part of it.
 *
 * It is a small store: subscribe() and snapshot() let React show its state, and the canvas draws position().
 */
export class SoundPlayer {
  constructor(makeContext = () => new AudioContext()) {
    this.makeContext = makeContext
    this.context = null
    this.node = null // the playing buffer source
    this.source = null // { key, unit, spectral, load() }
    this.signal = null
    this.rendered = null // { key, audio }
    this.window = [0, 0]
    this.freqWindow = null
    this.band = null
    this.cursor = 0
    this.speed = 1
    this.playing = false
    this.error = ''
    this.started = { at: 0, x: 0 } // context time and position when the current playback began
    this.listeners = new Set()
    this.state = this.read()
  }

  read() {
    return { playing: this.playing, speed: this.speed, band: this.band, cursor: this.cursor, error: this.error }
  }

  subscribe = (listener) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  snapshot = () => this.state

  emit() {
    this.state = this.read()
    for (const l of this.listeners) l()
  }

  clampX(x) {
    return Math.min(this.window[1], Math.max(this.window[0], x))
  }

  /** The trace to play. `key` identifies it: the same key again changes nothing. */
  setSource(source) {
    if (this.source?.key === source?.key) return
    const sameAxis = this.source && source && this.source.unit === source.unit
    const resume = this.playing && sameAxis
    this.halt()
    this.source = source
    this.signal = null
    this.rendered = null
    this.error = ''
    if (resume) this.play()
    else this.emit()
  }

  /** What the plot now shows: its x range and, for a spectrogram, its frequency range (else null). */
  setWindow(x, freq) {
    const sameX = x[0] === this.window[0] && x[1] === this.window[1]
    const sameF = freq?.[0] === this.freqWindow?.[0] && freq?.[1] === this.freqWindow?.[1]
    if (sameX && sameF) return
    const resume = this.playing
    const at = this.position()
    this.halt()
    this.window = [x[0], x[1]]
    this.freqWindow = freq ? [freq[0], freq[1]] : null
    // zooming (or panning) moves the frequency bars to the bottom and top of the new window
    if (!sameF) this.band = freq ? [Math.max(0, freq[0]), Math.max(0, freq[1])] : null
    this.cursor = at >= x[0] && at <= x[1] ? at : x[0]
    if (resume) this.play()
    else this.emit()
  }

  /** Move the scrubber (and carry on playing from there, if playing). */
  seek(x) {
    const resume = this.playing
    this.halt()
    this.cursor = this.clampX(x)
    if (resume) this.play()
    else this.emit()
  }

  /** Move the frequency bars; they stay inside the window and never cross. */
  setBand(lo, hi) {
    if (!this.freqWindow) return
    const floor = Math.max(0, this.freqWindow[0])
    const top = Math.max(floor, this.freqWindow[1])
    const a = Math.min(top, Math.max(floor, lo))
    const b = Math.min(top, Math.max(floor, hi))
    this.band = [Math.min(a, b), Math.max(a, b)]
    this.emit()
  }

  /** Apply a moved band to what is playing (called when a bar is let go, not on every pixel of the drag). */
  commitBand() {
    if (!this.playing) return
    this.halt()
    this.play()
  }

  setSpeed(speed) {
    if (this.playing) {
      this.started = { at: this.context.currentTime, x: this.position() }
      this.node.playbackRate.value = speed
    }
    this.speed = speed
    this.emit()
  }

  /** Where the scrubber is now, in x units. */
  position() {
    if (!this.playing) return this.cursor
    const seconds = (this.context.currentTime - this.started.at) * this.speed
    return this.clampX(this.started.x + seconds * this.source.unit)
  }

  audio() {
    this.signal ??= this.source.load()
    const nyquist = sampleRateOf(this.signal.t, this.source.unit) / 2
    // bars at the window's edges isolate nothing: only filter when they have been brought in, or zoomed
    const band = this.band && (this.band[0] > 0 || this.band[1] < nyquist * 0.999) ? this.band : null
    const key = `${this.window}|${band}`
    if (this.rendered?.key !== key) {
      const audio = renderAudio(this.signal, { from: this.window[0], to: this.window[1], unit: this.source.unit, band })
      this.rendered = { key, audio }
    }
    return this.rendered.audio
  }

  play() {
    if (!this.source || this.playing) return
    try {
      this.context ??= this.makeContext()
      void this.context.resume?.()
      const audio = this.audio()
      if (!audio.samples.length) {
        this.error = 'Nothing to play here'
        this.emit()
        return
      }
      // at the end (or past it), play starts over from the left edge
      const span = this.window[1] - this.window[0]
      if (this.cursor >= this.window[1] - span * 1e-3) this.cursor = this.window[0]
      const buffer = this.context.createBuffer(1, audio.samples.length, audio.rate)
      buffer.getChannelData(0).set(audio.samples)
      const node = this.context.createBufferSource()
      node.buffer = buffer
      node.playbackRate.value = this.speed
      node.connect(this.context.destination)
      node.onended = () => {
        if (this.node !== node) return // stopped on purpose, or replaced
        this.node = null
        this.playing = false
        this.cursor = this.window[1]
        this.emit()
      }
      node.start(0, Math.max(0, (this.cursor - this.window[0]) / this.source.unit))
      this.node = node
      this.started = { at: this.context.currentTime, x: this.cursor }
      this.playing = true
      this.error = ''
    } catch (e) {
      this.error = `Could not play: ${e.message}`
    }
    this.emit()
  }

  // stop the sound, leaving the scrubber where it had got to (without telling anyone: callers do)
  halt() {
    if (!this.playing) return
    this.cursor = this.position()
    this.playing = false
    const node = this.node
    this.node = null
    node?.stop()
  }

  pause() {
    this.halt()
    this.emit()
  }

  toggle() {
    if (this.playing) this.pause()
    else this.play()
  }

  dispose() {
    this.halt()
    void this.context?.close?.()
    this.context = null
  }
}
