import { describe, expect, it } from 'vitest'
import { bandPass, renderAudio, sampleRateOf } from './audio'
import { spectrum } from './fft'

const signal = (n, fs, f, t0 = 0) => {
  const t = Float64Array.from({ length: n }, (_, i) => t0 + i / fs)
  return { t, y: t.map((x) => f(x)) }
}
const tone = (f, a = 1) => (x) => a * Math.sin(2 * Math.PI * f * x)
const ampAt = (samples, rate, f) => {
  const s = spectrum(samples, rate, { window: 'Hann' })
  const k = Math.round(f / s.df)
  return Math.max(...s.amp.slice(k - 3, k + 4))
}

describe('sampleRateOf', () => {
  it('reads the rate from the spacing, in seconds or in milliseconds', () => {
    expect(sampleRateOf(signal(1000, 500, () => 0).t)).toBeCloseTo(500, 6)
    expect(sampleRateOf(Float64Array.from({ length: 100 }, (_, i) => i * 2), 1000)).toBeCloseTo(500, 6)
    expect(sampleRateOf([1])).toBe(1)
  })
})

describe('bandPass', () => {
  const fs = 1000
  const mix = signal(4096, fs, (x) => tone(50)(x) + tone(200)(x) + tone(400)(x)).y

  it('keeps the frequencies inside the band and removes the rest', () => {
    const out = bandPass(mix, fs, 150, 250)
    expect(ampAt(out, fs, 200)).toBeGreaterThan(0.85)
    expect(ampAt(out, fs, 50)).toBeLessThan(0.02)
    expect(ampAt(out, fs, 400)).toBeLessThan(0.02)
  })

  it('does not cut a side that is at 0 or the Nyquist frequency', () => {
    expect(ampAt(bandPass(mix, fs, 0, 250), fs, 50)).toBeGreaterThan(0.85)
    expect(ampAt(bandPass(mix, fs, 150, 500), fs, 400)).toBeGreaterThan(0.8)
    const all = bandPass(mix, fs, 0, 500)
    for (let i = 100; i < 3900; i += 137) expect(all[i]).toBeCloseTo(mix[i], 6)
  })
})

describe('renderAudio', () => {
  it('plays a data frequency as that frequency, for the length of the window', () => {
    const a = renderAudio(signal(4000, 1000, tone(100)), { from: 1, to: 3 })
    expect(a.rate).toBe(8000)
    expect(a.duration).toBeCloseTo(2, 3)
    expect(ampAt(a.samples, a.rate, 100)).toBeGreaterThan(0.7)
    expect(ampAt(a.samples, a.rate, 900)).toBeLessThan(0.02) // no strong image from the upsampling
  })

  it('removes the offset and scales to a comfortable, unclipped volume', () => {
    const a = renderAudio(signal(2000, 1000, (x) => 5000 + 300 * tone(80)(x)), { from: 0, to: 1.9 })
    const peak = Math.max(...a.samples.map(Math.abs))
    expect(peak).toBeGreaterThan(0.75)
    expect(peak).toBeLessThanOrEqual(0.85)
    expect(a.samples.reduce((s, v) => s + v, 0) / a.samples.length).toBeLessThan(0.01)
    expect(Math.abs(a.samples[0])).toBe(0) // faded in
  })

  it('isolates a band, boosting it but only so far', () => {
    const mix = signal(4000, 1000, (x) => tone(50)(x) + tone(300, 0.2)(x))
    const a = renderAudio(mix, { from: 0, to: 3.9, band: [250, 350] })
    expect(ampAt(a.samples, a.rate, 300)).toBeGreaterThan(0.6)
    expect(ampAt(a.samples, a.rate, 50)).toBeLessThan(0.02)
    const empty = renderAudio(mix, { from: 0, to: 3.9, band: [420, 480] })
    expect(Math.max(...empty.samples.map(Math.abs))).toBeLessThan(0.4) // near-silence is not blown up to full volume (0.8)
  })

  it('takes x in milliseconds for date axes, and stays silent outside the data', () => {
    const base = signal(1000, 1000, tone(100))
    const ms = { t: base.t.map((x) => x * 1000), y: base.y }
    const a = renderAudio(ms, { from: 0, to: 2000, unit: 1000 })
    expect(a.duration).toBeCloseTo(2, 3)
    const late = a.samples.slice(Math.round(a.rate * 1.2), Math.round(a.rate * 1.9))
    expect(Math.max(...late.map(Math.abs))).toBeLessThan(1e-6)
  })

  it('handles uneven sampling, fast data and an empty window', () => {
    const t = Float64Array.from({ length: 500 }, (_, i) => i / 100 + (i % 2) * 0.002)
    const uneven = renderAudio({ t, y: t.map(tone(10)) }, { from: 0, to: 4 })
    expect(uneven.samples.every(Number.isFinite)).toBe(true)
    const fast = renderAudio(signal(96000 * 1, 96000, tone(1000)), { from: 0, to: 0.9 })
    expect(fast.rate).toBe(48000)
    expect(ampAt(fast.samples, fast.rate, 1000)).toBeGreaterThan(0.6)
    expect(renderAudio(signal(10, 10, () => 1), { from: 1, to: 1 }).samples).toHaveLength(0)
  })

  it('caps how long a buffer it will build', () => {
    const a = renderAudio(signal(1000, 0.01, tone(0.001)), { from: 0, to: 100000 })
    expect(a.samples.length).toBeLessThanOrEqual(12e6)
    expect(a.truncated).toBe(true)
  })
})
