import { describe, expect, it } from 'vitest'
import { SoundPlayer } from './player'

// a stand-in for the browser's AudioContext whose clock the test moves by hand
function fakeContext() {
  const ctx = {
    currentTime: 0,
    destination: {},
    started: [],
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createBuffer: (channels, length, rate) => {
      const data = new Float32Array(length)
      return { length, sampleRate: rate, getChannelData: () => data }
    },
    createBufferSource: () => {
      const node = {
        playbackRate: { value: 1 },
        connect: () => {},
        start: (when, offset) => ctx.started.push({ node, offset }),
        stop: () => (node.stopped = true),
      }
      return node
    },
  }
  return ctx
}

const t = Float64Array.from({ length: 10000 }, (_, i) => i / 1000)
const source = (key = 'a') => ({ key, unit: 1, load: () => ({ t, y: t.map((x) => Math.sin(2 * Math.PI * 100 * x)) }) })

function setup(freq = null) {
  const ctx = fakeContext()
  const player = new SoundPlayer(() => ctx)
  player.setSource(source())
  player.setWindow([0, 10], freq)
  return { ctx, player }
}

describe('SoundPlayer', () => {
  it('moves the scrubber with the audio clock, at the chosen speed', () => {
    const { ctx, player } = setup()
    player.play()
    expect(player.snapshot().playing).toBe(true)
    ctx.currentTime = 2
    expect(player.position()).toBeCloseTo(2, 9)
    player.setSpeed(3) // from here on, three times as fast
    ctx.currentTime = 3
    expect(player.position()).toBeCloseTo(5, 9)
    expect(ctx.started[0].node.playbackRate.value).toBe(3)
    player.pause()
    expect(player.snapshot().playing).toBe(false)
    ctx.currentTime = 50
    expect(player.position()).toBeCloseTo(5, 9)
    expect(ctx.started[0].node.stopped).toBe(true)
  })

  it('plays from wherever it was scrubbed to', () => {
    const { ctx, player } = setup()
    player.seek(7.5)
    player.play()
    expect(ctx.started[0].offset).toBeCloseTo(7.5, 9)
    player.seek(2) // scrubbing while playing carries on from there
    expect(ctx.started).toHaveLength(2)
    expect(ctx.started[1].offset).toBeCloseTo(2, 9)
  })

  it('keeps the scrubber and playback inside the zoomed window', () => {
    const { ctx, player } = setup()
    player.seek(8)
    player.setWindow([2, 5], null)
    expect(player.position()).toBe(2) // 8 is outside: back to the left edge
    player.seek(100)
    expect(player.position()).toBe(5)
    player.seek(3)
    player.play()
    expect(ctx.started[0].offset).toBeCloseTo(1, 9) // one second into the 2 to 5 s buffer
    expect(ctx.started[0].node.buffer.length / ctx.started[0].node.buffer.sampleRate).toBeCloseTo(3, 3)
    ctx.currentTime = 60
    expect(player.position()).toBe(5)
  })

  it('stops at the end, and starts over from the left on the next play', () => {
    const { ctx, player } = setup()
    player.play()
    ctx.currentTime = 10
    ctx.started[0].node.onended()
    expect(player.snapshot()).toMatchObject({ playing: false, cursor: 10 })
    player.play()
    expect(ctx.started[1].offset).toBe(0)
  })

  it('puts the frequency bars at the edges of the window and keeps them inside it', () => {
    const { player } = setup([-2, 500])
    expect(player.snapshot().band).toEqual([0, 500])
    player.setBand(80, 120)
    expect(player.snapshot().band).toEqual([80, 120])
    player.setBand(900, -5) // out of range and crossed
    expect(player.snapshot().band).toEqual([0, 500])
    player.setWindow([0, 10], [50, 200]) // zoom: the bars follow
    expect(player.snapshot().band).toEqual([50, 200])
    player.setBand(10, 150)
    expect(player.snapshot().band).toEqual([50, 150])
    player.setWindow([1, 4], [50, 200]) // only time zoomed: the bars stay where they were put
    expect(player.snapshot().band).toEqual([50, 150])
  })

  it('filters to the band only when the bars isolate something', () => {
    const { ctx, player } = setup([-2, 500])
    const loudness = () => {
      const data = ctx.started.at(-1).node.buffer.getChannelData(0)
      return Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length)
    }
    player.play()
    const full = loudness()
    player.setBand(300, 400) // the 100 Hz tone is outside
    player.commitBand()
    expect(ctx.started).toHaveLength(2)
    expect(loudness()).toBeLessThan(full / 5)
  })

  it('reports a browser that cannot play instead of throwing', () => {
    const player = new SoundPlayer(() => {
      throw new Error('no audio here')
    })
    player.setSource(source())
    player.setWindow([0, 10], null)
    player.play()
    expect(player.snapshot()).toMatchObject({ playing: false, error: 'Could not play: no audio here' })
  })

  it('tells subscribers about changes and can unsubscribe', () => {
    const { player } = setup()
    let calls = 0
    const off = player.subscribe(() => calls++)
    player.seek(1)
    off()
    player.seek(2)
    expect(calls).toBe(1)
  })
})
