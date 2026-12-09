import { fft, nextPow2 } from './fft'

// Turning a column of numbers into sound. The X values are taken to be seconds: a sample at x = 2.5 plays 2.5 s
// into the recording (at normal speed), so a 50 Hz wiggle in the data is heard as a 50 Hz tone.

const MIN_RATE = 8000 // browsers must accept audio buffers from 8 to 96 kHz
const MAX_RATE = 48000
const MAX_SAMPLES = 12e6 // about 50 MB of audio

/** Samples per second of data, from the median spacing of ascending times (`unit` = x units per second). */
export function sampleRateOf(t, unit = 1) {
  const steps = []
  const stride = Math.max(1, Math.floor((t.length - 1) / 5000))
  for (let i = stride; i < t.length; i += stride) {
    const d = (t[i] - t[i - stride]) / stride
    if (d > 0) steps.push(d)
  }
  if (!steps.length) return 1
  steps.sort((a, b) => a - b)
  return unit / steps[steps.length >> 1]
}

/**
 * Keep only the frequencies between `lo` and `hi` Hz (with a short, smooth roll-off outside so the cut doesn't
 * ring). A limit at 0 or at the Nyquist frequency cuts nothing on that side.
 */
export function bandPass(values, fs, lo, hi) {
  const n = values.length
  const size = nextPow2(n + Math.min(n, 4096)) // padding keeps the end from wrapping round into the start
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  re.set(values)
  fft(re, im)
  const df = fs / size
  const edge = Math.max(4 * df, (hi - lo) * 0.02)
  const fade = (d) => (d >= 0 ? 1 : d <= -edge ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * d) / edge))
  for (let k = 0; k <= size / 2; k++) {
    const f = k * df
    const gain = (lo > 0 ? fade(f - lo) : 1) * (hi < fs / 2 ? fade(hi - f) : 1)
    re[k] *= gain
    im[k] *= gain
    if (k > 0 && k < size / 2) {
      re[size - k] *= gain
      im[size - k] *= gain
    }
  }
  // inverse FFT by way of the forward one: conjugate, transform, conjugate, divide
  for (let i = 0; i < size; i++) im[i] = -im[i]
  fft(re, im)
  return Float64Array.from({ length: n }, (_, i) => re[i] / size)
}

// The data on an even time grid: linear interpolation, or an average where several samples share a grid step.
// Stretches outside the data are silent.
function onGrid(t, y, from, rate, unit, count) {
  const step = unit / rate
  const out = new Float64Array(count).fill(NaN)
  const n = t.length
  let j = 0
  for (let i = 0; i < count; i++) {
    const at = from + i * step
    while (j < n && t[j] < at - step / 2) j++
    let sum = 0
    let hits = 0
    for (let k = j; k < n && t[k] < at + step / 2; k++) {
      sum += y[k]
      hits++
    }
    if (hits > 1) out[i] = sum / hits
    else if (at >= t[0] && at <= t[n - 1]) {
      let r = hits ? j : Math.max(1, j)
      while (r < n - 1 && t[r] < at) r++
      const a = Math.max(0, r - 1)
      const span = t[r] - t[a]
      out[i] = span > 0 ? y[a] + ((y[r] - y[a]) * (at - t[a])) / span : y[r]
    }
  }
  return out
}

const peakOf = (a) => {
  let p = 0
  for (let i = 0; i < a.length; i++) p = Math.max(p, Math.abs(a[i]))
  return p
}

/**
 * The audio for the part of a signal between x = `from` and x = `to`: the average removed, optionally only the
 * frequencies in `band`, scaled to a comfortable volume, and resampled to a rate a browser can play.
 *
 * @param {{t: ArrayLike<number>, y: ArrayLike<number>}} signal ascending times and finite values
 * @param {{from: number, to: number, unit?: number, band?: [number, number]|null}} opts `unit` is how many x units
 *   make a second (1000 for date axes, whose x is in milliseconds)
 * @returns {{ samples: Float32Array, rate: number, duration: number, truncated: boolean }}
 */
export function renderAudio({ t, y }, { from, to, unit = 1, band = null }) {
  let duration = (to - from) / unit
  if (!(duration > 0) || t.length < 2) return { samples: new Float32Array(0), rate: MIN_RATE, duration: 0, truncated: false }
  const dataRate = sampleRateOf(t, unit)
  let rate = Math.round(Math.min(MAX_RATE, Math.max(MIN_RATE, dataRate * 4)))
  let truncated = false
  if (duration * rate > MAX_SAMPLES) {
    rate = Math.max(MIN_RATE, Math.floor(MAX_SAMPLES / duration))
    truncated = duration * rate > MAX_SAMPLES
    duration = Math.min(duration, MAX_SAMPLES / rate)
  }
  const gridRate = Math.min(dataRate, rate)
  const count = Math.floor(duration * gridRate + 1e-9) + 1
  let grid = onGrid(t, y, from, gridRate, unit, count)

  let sum = 0
  let seen = 0
  for (let i = 0; i < count; i++) {
    if (Number.isFinite(grid[i])) {
      sum += grid[i]
      seen++
    }
  }
  const mean = seen ? sum / seen : 0
  grid = grid.map((v) => (Number.isFinite(v) ? v - mean : 0))

  const loudness = peakOf(grid)
  if (band && count > 1 && (band[0] > 0 || band[1] < gridRate / 2)) grid = bandPass(grid, gridRate, band[0], band[1])
  // bring the loudest point to 0.8 of full scale, but never boost an isolated quiet band more than 20 times
  const reference = Math.max(peakOf(grid), loudness / 20)
  const gain = reference > 0 ? 0.8 / reference : 0

  const total = Math.max(1, Math.round(duration * rate))
  const samples = new Float32Array(total)
  const ratio = gridRate / rate
  const at = (i) => grid[Math.min(count - 1, Math.max(0, i))]
  for (let i = 0; i < total; i++) {
    const p = i * ratio
    const k = Math.floor(p)
    const f = p - k
    // Catmull-Rom: smoother than straight lines between samples, which would add a harsh buzz
    const a = at(k - 1)
    const b = at(k)
    const c = at(k + 1)
    const d = at(k + 2)
    const v = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    samples[i] = Math.max(-1, Math.min(1, v * gain))
  }
  // a few milliseconds of fade at both ends, so starting and stopping don't click
  const ramp = Math.min(Math.floor(rate * 0.005), total >> 1)
  for (let i = 0; i < ramp; i++) {
    samples[i] *= i / ramp
    samples[total - 1 - i] *= i / ramp
  }
  return { samples, rate, duration: total / rate, truncated }
}
