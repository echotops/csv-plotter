import { describe, expect, it } from 'vitest'
import { applyScale, fft, nextPow2, prevPow2, spectrogram, spectrum, windowCoeffs } from './fft'

const sine = (n, fs, f, amp = 1, phase = 0) =>
  Float64Array.from({ length: n }, (_, i) => amp * Math.sin(2 * Math.PI * f * (i / fs) + phase))
const peakOf = (s) => {
  let k = 1
  for (let i = 1; i < s.amp.length; i++) if (s.amp[i] > s.amp[k]) k = i
  return { f: s.freq[k], a: s.amp[k] }
}

describe('fft', () => {
  it('matches a direct DFT', () => {
    const n = 16
    const x = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 1.3) + 0.5 * Math.cos(i * 4.1) + i / 10)
    const re = Float64Array.from(x)
    const im = new Float64Array(n)
    fft(re, im)
    for (let k = 0; k < n; k++) {
      let dr = 0
      let di = 0
      for (let t = 0; t < n; t++) {
        dr += x[t] * Math.cos((2 * Math.PI * k * t) / n)
        di -= x[t] * Math.sin((2 * Math.PI * k * t) / n)
      }
      expect(re[k]).toBeCloseTo(dr, 9)
      expect(im[k]).toBeCloseTo(di, 9)
    }
  })
  it('refuses lengths that are not powers of two', () => {
    expect(() => fft(new Float64Array(6), new Float64Array(6))).toThrow(/power of two/)
  })
  it('rounds to powers of two', () => {
    expect([nextPow2(1), nextPow2(5), nextPow2(1024), nextPow2(1025)]).toEqual([1, 8, 1024, 2048])
    expect([prevPow2(1), prevPow2(5), prevPow2(1024), prevPow2(2047)]).toEqual([1, 4, 1024, 1024])
  })
})

describe('windows', () => {
  it('has the standard shapes', () => {
    const hann = windowCoeffs('Hann', 9)
    expect(hann[0]).toBeCloseTo(0, 12)
    expect(hann[4]).toBeCloseTo(1, 12)
    expect(windowCoeffs('Hamming', 9)[0]).toBeCloseTo(0.08, 12)
    expect(windowCoeffs('Blackman', 9)[0]).toBeCloseTo(0, 12)
    expect(Array.from(windowCoeffs('None', 4))).toEqual([1, 1, 1, 1])
  })
})

describe('spectrum', () => {
  it('puts a sine at its frequency with its amplitude, for every window', () => {
    for (const window of ['None', 'Hann', 'Hamming', 'Blackman']) {
      const s = spectrum(sine(1024, 1024, 50, 3), 1024, { window })
      const { f, a } = peakOf(s)
      expect(f).toBeCloseTo(50, 9)
      expect(a).toBeGreaterThan(window === 'None' ? 2.999 : 2.9)
      expect(a).toBeLessThan(3.001)
    }
  })
  it('finds two tones and reports the frequency axis from the sample rate', () => {
    const a = sine(2048, 200, 12.5, 2)
    const b = sine(2048, 200, 40, 1)
    const s = spectrum(a.map((v, i) => v + b[i]), 200)
    expect(s.df).toBeCloseTo(200 / 2048, 12)
    expect(s.freq[s.freq.length - 1]).toBeCloseTo(100, 9) // Nyquist
    const near = (f) => s.amp[Math.round(f / s.df)]
    expect(near(12.5)).toBeGreaterThan(1.8)
    expect(near(40)).toBeGreaterThan(0.9)
    expect(near(25)).toBeLessThan(0.02)
  })
  it('removes the mean unless told not to', () => {
    const flat = new Float64Array(256).fill(5)
    expect(spectrum(flat, 100, { window: 'None' }).amp[0]).toBeCloseTo(0, 9)
    expect(spectrum(flat, 100, { window: 'None', detrend: false }).amp[0]).toBeCloseTo(5, 9)
  })
  it('pads lengths that are not powers of two', () => {
    const s = spectrum(sine(1000, 1000, 100, 1), 1000, { window: 'Hann' })
    expect(s.nfft).toBe(1024)
    expect(peakOf(s).f).toBeCloseTo(100, 0)
    expect(peakOf(s).a).toBeGreaterThan(0.9)
  })
  it('Welch averaging smooths noise (a lower spread across the spectrum)', () => {
    let seed = 12345 // mulberry32: a small seeded generator, so the test is repeatable
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const noise = Float64Array.from({ length: 8192 }, () => random() - 0.5)
    const spread = (s) => {
      const m = s.amp.reduce((a, v) => a + v, 0) / s.amp.length
      return Math.sqrt(s.amp.reduce((a, v) => a + (v - m) ** 2, 0) / s.amp.length) / m
    }
    const plain = spectrum(noise, 1000)
    const welch = spectrum(noise, 1000, { welch: true, seg: 512 })
    expect(welch.segments).toBeGreaterThan(20)
    expect(welch.freq).toHaveLength(257)
    expect(spread(welch)).toBeLessThan(spread(plain) * 0.6)
  })
  it('refuses fewer than two samples', () => {
    expect(() => spectrum([1], 10)).toThrow(/two samples/)
  })
})

describe('scales', () => {
  it('turns amplitude into power or decibels', () => {
    expect(Array.from(applyScale(Float64Array.of(1, 2), 'Power'))).toEqual([1, 4])
    const db = applyScale(Float64Array.of(1, 10, 0.1), 'dB')
    expect(db[0]).toBeCloseTo(0, 12)
    expect(db[1]).toBeCloseTo(20, 12)
    expect(db[2]).toBeCloseTo(-20, 12)
    expect(Number.isFinite(applyScale(Float64Array.of(0, 1), 'dB')[0])).toBe(true) // empty bins stay finite
    const same = Float64Array.of(1, 2)
    expect(applyScale(same, 'Amplitude')).toBe(same)
  })
})

describe('spectrogram', () => {
  it('follows a tone that jumps from one frequency to another', () => {
    const fs = 1000
    const first = sine(2048, fs, 100, 1)
    const second = sine(2048, fs, 300, 1)
    const g = spectrogram(Float64Array.from([...first, ...second]), fs, { size: 256 })
    const rowPeak = (frame) => {
      let best = 0
      g.z.forEach((row, r) => {
        if (row[frame] > g.z[best][frame]) best = r
      })
      return g.freq[best]
    }
    expect(rowPeak(2)).toBeCloseTo(100, -1)
    expect(rowPeak(g.times.length - 3)).toBeCloseTo(300, -1)
    expect(g.z).toHaveLength(129)
    expect(g.times[1] - g.times[0]).toBeCloseTo(g.dt, 12)
    expect(g.df).toBeCloseTo(fs / 256, 12)
  })
  it('caps the number of frames and frequency rows for long recordings', () => {
    const g = spectrogram(sine(200000, 1000, 50), 1000, { size: 2048, maxFrames: 100, maxBins: 128 })
    expect(g.times.length).toBeLessThanOrEqual(100)
    expect(g.z.length).toBeLessThanOrEqual(128)
    expect(g.freq[g.freq.length - 1]).toBeLessThanOrEqual(500)
  })
  it('shrinks the window to fit short data', () => {
    const g = spectrogram(sine(100, 100, 10), 100, { size: 1024 })
    expect(g.z.length).toBe(33) // a 64-sample window
  })
})
