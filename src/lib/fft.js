import { mean } from './data'

// Fourier analysis: a radix-2 FFT, window functions, and the amplitude spectrum / spectrogram built on them.
// Amplitudes are scaled so a sine wave of amplitude A shows up as a peak of height A (whatever the window).

export const WINDOWS = ['Hann', 'Hamming', 'Blackman', 'None']
export const SPECTRUM_SCALES = ['Amplitude', 'Power', 'dB']

export const nextPow2 = (n) => 2 ** Math.ceil(Math.log2(Math.max(n, 1)))
export const prevPow2 = (n) => 2 ** Math.floor(Math.log2(Math.max(n, 1)))

const twiddles = new Map()
function twiddlesFor(n) {
  let t = twiddles.get(n)
  if (!t) {
    t = { cos: new Float64Array(n / 2), sin: new Float64Array(n / 2) }
    for (let k = 0; k < n / 2; k++) {
      t.cos[k] = Math.cos((2 * Math.PI * k) / n)
      t.sin[k] = -Math.sin((2 * Math.PI * k) / n)
    }
    twiddles.set(n, t)
  }
  return t
}

/** In-place forward FFT of the complex signal (re, im); the length must be a power of two. */
export function fft(re, im) {
  const n = re.length
  if (n < 2) return
  if ((n & (n - 1)) !== 0) throw new Error('FFT length must be a power of two')
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  const { cos, sin } = twiddlesFor(n)
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = n / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const a = start + k
        const b = a + half
        const xr = re[b] * cos[t] - im[b] * sin[t]
        const xi = re[b] * sin[t] + im[b] * cos[t]
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
      }
    }
  }
}

/** Window coefficients of length n (symmetric forms; "None" is all ones). */
export function windowCoeffs(name, n) {
  const w = new Float64Array(n)
  const d = Math.max(n - 1, 1)
  for (let i = 0; i < n; i++) {
    const c = (2 * Math.PI * i) / d
    if (name === 'Hann') w[i] = 0.5 - 0.5 * Math.cos(c)
    else if (name === 'Hamming') w[i] = 0.54 - 0.46 * Math.cos(c)
    else if (name === 'Blackman') w[i] = 0.42 - 0.5 * Math.cos(c) + 0.08 * Math.cos(2 * c)
    else w[i] = 1
  }
  return w
}

// Amplitude of each bin 0..nfft/2 for one block: `block` is windowed and zero-padded to nfft first.
function blockPower(block, w, nfft, remove) {
  const n = block.length
  const re = new Float64Array(nfft)
  const im = new Float64Array(nfft)
  const m = remove ? mean(block) : 0
  for (let i = 0; i < n; i++) re[i] = (block[i] - m) * w[i]
  fft(re, im)
  const bins = nfft / 2 + 1
  const p = new Float64Array(bins)
  for (let k = 0; k < bins; k++) p[k] = re[k] * re[k] + im[k] * im[k]
  return p
}

const sumOf = (w) => {
  let s = 0
  for (let i = 0; i < w.length; i++) s += w[i]
  return s
}

/** Amplitude from a power-sum of |X|^2 (one-sided: every bin but DC and Nyquist counts twice). */
function toAmplitude(p, nfft, norm) {
  const out = new Float64Array(p.length)
  for (let k = 0; k < p.length; k++) {
    const edge = k === 0 || k === nfft / 2
    out[k] = ((edge ? 1 : 2) * Math.sqrt(p[k])) / norm
  }
  return out
}

/** Amplitudes in the chosen scale: "Amplitude" as is, "Power" as amplitude squared, "dB" as 20 log10 of amplitude. */
export function applyScale(amp, scale) {
  if (scale === 'Power') return amp.map((a) => a * a)
  if (scale === 'dB') {
    let peak = 0
    for (let i = 0; i < amp.length; i++) if (amp[i] > peak) peak = amp[i]
    const floor = Math.max(peak * 1e-12, 1e-300) // keeps empty bins finite, 240 dB under the peak
    return amp.map((a) => 20 * Math.log10(Math.max(a, floor)))
  }
  return amp
}

/**
 * The amplitude spectrum of evenly sampled values.
 *
 * @param {ArrayLike<number>} values finite samples
 * @param {number} fs sample rate (samples per unit of time; Hz for seconds)
 * @param {{window?: string, detrend?: boolean, welch?: boolean, seg?: number}} opts with `welch`, the values
 *   are cut into overlapping segments of `seg` samples whose spectra are averaged (smoother, coarser)
 * @returns {{ freq: Float64Array, amp: Float64Array, df: number, nfft: number, segments: number }}
 */
export function spectrum(values, fs, { window = 'Hann', detrend = true, welch = false, seg = 1024 } = {}) {
  const n = values.length
  if (n < 2) throw new Error('need at least two samples')
  let length = n
  let hop = n
  if (welch) {
    length = Math.min(prevPow2(Math.max(2, Math.round(seg))), prevPow2(n))
    hop = Math.max(1, length >> 1)
  }
  const w = windowCoeffs(window, length)
  const nfft = nextPow2(length)
  const bins = nfft / 2 + 1
  const total = new Float64Array(bins)
  let segments = 0
  for (let start = 0; start + length <= n; start += hop) {
    const p = blockPower(Array.prototype.slice.call(values, start, start + length), w, nfft, detrend)
    for (let k = 0; k < bins; k++) total[k] += p[k]
    segments++
    if (!welch) break
  }
  for (let k = 0; k < bins; k++) total[k] /= segments
  const amp = toAmplitude(total, nfft, sumOf(w))
  const df = fs / nfft
  const freq = Float64Array.from({ length: bins }, (_, k) => k * df)
  return { freq, amp, df, nfft, segments }
}

/**
 * Frequency content over time: overlapping windows of `size` samples (a power of two), each turned into a spectrum.
 * At most `maxFrames` frames are used (the hop grows to fit), and at most `maxBins` frequency rows (neighbouring
 * bins are merged, keeping the strongest), so long recordings stay quick to draw.
 *
 * @returns {{ times: Float64Array, freq: Float64Array, z: Float64Array[], dt: number, df: number }} `z[row][frame]`,
 *   row 0 being the lowest frequency, in amplitude (scale it with applyScale)
 */
export function spectrogram(values, fs, { window = 'Hann', detrend = true, size = 512, maxFrames = 600, maxBins = 400 } = {}) {
  const n = values.length
  const length = Math.min(prevPow2(Math.max(4, Math.round(size))), prevPow2(n))
  if (length < 4) throw new Error('need at least four samples')
  const w = windowCoeffs(window, length)
  const norm = sumOf(w)
  let hop = Math.max(1, length >> 1)
  const frames = Math.floor((n - length) / hop) + 1
  if (frames > maxFrames) hop = Math.ceil((n - length) / (maxFrames - 1))
  const starts = []
  for (let s = 0; s + length <= n; s += hop) starts.push(s)
  const bins = length / 2 + 1
  const group = Math.max(1, Math.ceil(bins / maxBins))
  const rows = Math.ceil(bins / group)
  const z = Array.from({ length: rows }, () => new Float64Array(starts.length))
  starts.forEach((s, f) => {
    const amp = toAmplitude(blockPower(Array.prototype.slice.call(values, s, s + length), w, length, detrend), length, norm)
    for (let k = 0; k < bins; k++) {
      const r = Math.floor(k / group)
      if (amp[k] > z[r][f]) z[r][f] = amp[k]
    }
  })
  const df = (fs / length) * group
  const dt = hop / fs
  const times = Float64Array.from(starts, (s) => (s + length / 2) / fs)
  const freq = Float64Array.from({ length: rows }, (_, r) => (r * group * fs) / length)
  return { times, freq, z, dt, df }
}
