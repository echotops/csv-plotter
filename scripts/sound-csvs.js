// Paste into a browser console to download three CSVs (time_s, signal) made to be played with the Sound button
// and looked at as spectrograms: Plot type "Spectrogram", Process → Scale "dB", Segment length 512.
;(() => {
  const MESSAGE = 'HI ETHAN' // drawn on the first file's spectrogram
  const FS = 8000 // samples per second, so frequencies up to 4000 Hz
  const TAU = 2 * Math.PI

  // --- building blocks: each adds something into the signal y, starting t0 seconds in ---------------------

  const track = (seconds) => new Float64Array(Math.round(seconds * FS))

  function each(y, t0, dur, fn) {
    const start = Math.round(t0 * FS)
    const n = Math.round(dur * FS)
    for (let i = 0; i < n && start + i < y.length; i++) y[start + i] += fn(i / FS, i / n)
  }
  // 10 ms fade in and out, so nothing clicks
  const edges = (t, dur) => Math.min(1, t / 0.01, (dur - t) / 0.01)

  const note = (y, t0, dur, f, amp, harmonics = [1], decay = 0) =>
    each(y, t0, dur, (t) => {
      let v = 0
      harmonics.forEach((h, k) => (v += h * Math.sin(TAU * f * (k + 1) * t)))
      return amp * v * Math.exp(-decay * t) * edges(t, dur)
    })

  // a tone gliding from f0 to f1
  const sweep = (y, t0, dur, f0, f1, amp) =>
    each(y, t0, dur, (t) => amp * Math.sin(TAU * (f0 * t + ((f1 - f0) * t * t) / (2 * dur))) * edges(t, dur))

  const kick = (y, t0, amp = 0.9) =>
    each(y, t0, 0.18, (t) => amp * Math.sin(TAU * (45 * t + 4 * (1 - Math.exp(-30 * t)))) * Math.exp(-18 * t))

  const hat = (y, t0, amp = 0.1) => each(y, t0, 0.04, (t) => amp * (Math.random() * 2 - 1) * Math.exp(-90 * t))

  // Draws a picture into the spectrogram: draw() paints white on a canvas whose width is time and whose height is
  // frequency (top = fHi), and every lit pixel becomes a bit of tone at that time and frequency.
  function paint(y, t0, dur, fLo, fHi, amp, draw) {
    const W = Math.round(dur * 50)
    const H = Math.round((fHi - fLo) / 20)
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = ctx.strokeStyle = '#fff'
    ctx.lineWidth = 4
    ctx.lineCap = ctx.lineJoin = 'round'
    draw(ctx, W, H)
    const px = ctx.getImageData(0, 0, W, H).data
    for (let row = 0; row < H; row++) {
      const lit = Array.from({ length: W }, (_, col) => px[(row * W + col) * 4 + 3] / 255)
      if (!lit.some((v) => v > 0)) continue
      const f = fHi - (row + 0.5) * ((fHi - fLo) / H)
      const phase = Math.random() * TAU
      each(y, t0, dur, (t, frac) => {
        const at = frac * (W - 1)
        const a = Math.floor(at)
        const level = lit[a] + (lit[Math.min(W - 1, a + 1)] - lit[a]) * (at - a)
        return level ? amp * level * Math.sin(TAU * f * t + phase) : 0
      })
    }
  }

  const words = (text) => (ctx, W, H) => {
    ctx.font = `900 ${H}px Arial, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.translate(W / 2, H / 2)
    ctx.scale(Math.min(1, (W * 0.96) / ctx.measureText(text).width), 1)
    ctx.fillText(text, 0, H * 0.05)
  }

  const shape = (build, fill) => (ctx, W, H) => {
    ctx.beginPath()
    build(ctx, W, H)
    if (fill) ctx.fill()
    else ctx.stroke()
  }

  // --- 1: a message over a little groove -----------------------------------------------------------------

  function message() {
    const y = track(10)
    paint(y, 0.4, 9.2, 1900, 3500, 0.05, words(MESSAGE))
    paint(y, 0.4, 9.2, 1450, 1800, 0.07, shape((c, W, H) => {
      for (let x = 2; x < W - 2; x++) c.lineTo(x, H / 2 + Math.sin(x / 9) * H * 0.35)
    }))
    const bass = [110, 110, 146.83, 164.81, 130.81, 130.81, 98, 123.47]
    const lead = [440, 523.25, 659.25, 523.25, 587.33, 698.46, 880, 659.25]
    for (let beat = 0; beat < 20; beat++) {
      const t = beat * 0.5
      note(y, t, 0.45, bass[beat % 8], 0.35, [1, 0.5, 0.25, 0.12], 4)
      note(y, t + 0.25, 0.2, lead[beat % 8], 0.12, [1, 0.3], 9)
      kick(y, t, 0.6)
      hat(y, t + 0.25)
    }
    return y
  }

  // --- 2: a smiley, a heart and a star -------------------------------------------------------------------

  function doodles() {
    const y = track(12)
    const art = (t0, draw) => paint(y, t0, 3, 900, 3300, 0.045, draw)
    art(0.5, (ctx, W, H) => {
      shape((c) => c.ellipse(W / 2, H / 2, W * 0.45, H * 0.45, 0, 0, TAU))(ctx, W, H)
      for (const x of [0.35, 0.65])
        shape((c) => c.ellipse(W * x, H * 0.36, W * 0.05, H * 0.08, 0, 0, TAU), true)(ctx, W, H)
      shape((c) => c.ellipse(W / 2, H * 0.52, W * 0.25, H * 0.22, 0, 0.1 * Math.PI, 0.9 * Math.PI))(ctx, W, H)
    })
    art(4.5, shape((c, W, H) => {
      c.moveTo(W * 0.5, H * 0.92)
      c.bezierCurveTo(W * -0.15, H * 0.5, W * 0.15, H * -0.1, W * 0.5, H * 0.3)
      c.bezierCurveTo(W * 0.85, H * -0.1, W * 1.15, H * 0.5, W * 0.5, H * 0.92)
    }, true))
    art(8.5, shape((c, W, H) => {
      for (let i = 0; i <= 5; i++) {
        const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5
        c.lineTo(W / 2 + Math.cos(a) * W * 0.46, H / 2 + Math.sin(a) * H * 0.46)
      }
    }))
    sweep(y, 3.6, 0.8, 200, 3800, 0.25)
    sweep(y, 7.6, 0.8, 3800, 200, 0.25)
    for (const f of [130.81, 164.81, 196]) note(y, 0, 12, f, 0.07, [1, 0.4])
    for (let beat = 0; beat < 24; beat++) {
      kick(y, beat * 0.5, 0.55)
      hat(y, beat * 0.5 + 0.25, 0.08)
    }
    // little melody underneath the pictures
    const tune = [523.25, 659.25, 783.99, 659.25, 698.46, 587.33]
    for (let i = 0; i < 36; i++) note(y, 0.17 + i * 0.33, 0.22, tune[i % 6], 0.08, [1], 7)
    return y
  }

  // --- 3: a rocket launch --------------------------------------------------------------------------------

  function launch() {
    const y = track(12)
    ;['3', '2', '1'].forEach((digit, i) => {
      note(y, 0.5 + i, 0.25, 880, 0.35)
      paint(y, 0.2 + i * 1.05, 0.95, 1600, 3200, 0.05, (ctx, W, H) => {
        ctx.font = `900 ${H}px Arial, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.translate(W / 2, H / 2)
        ctx.scale(Math.max(1, (W * 0.8) / ctx.measureText(digit).width), 1) // fill the beat's width
        ctx.fillText(digit, 0, H * 0.05)
      })
    })
    note(y, 3.5, 0.7, 1320, 0.4)
    // the engine: low, filtered noise that builds and then fades into the distance, and a rising drone
    let low = 0
    each(y, 3.5, 8.5, (t) => {
      low += 0.12 * (Math.random() * 2 - 1 - low)
      return 0.55 * low * Math.min(1, t / 1.2) * Math.min(1, (8.5 - t) / 3)
    })
    sweep(y, 3.5, 8, 60, 420, 0.18)
    sweep(y, 3.5, 8, 90, 630, 0.1)
    // the rocket itself
    paint(y, 4.3, 2.6, 900, 3700, 0.05, (ctx, W, H) => {
      shape((c) => {
        c.moveTo(W * 0.5, H * 0.03)
        c.quadraticCurveTo(W * 0.78, H * 0.25, W * 0.68, H * 0.7)
        c.lineTo(W * 0.32, H * 0.7)
        c.quadraticCurveTo(W * 0.22, H * 0.25, W * 0.5, H * 0.03)
      })(ctx, W, H)
      shape((c) => c.ellipse(W / 2, H * 0.34, W * 0.09, H * 0.07, 0, 0, TAU))(ctx, W, H)
      for (const [from, to] of [[0.32, 0.1], [0.68, 0.9]])
        shape((c) => {
          c.moveTo(W * from, H * 0.5)
          c.lineTo(W * to, H * 0.78)
          c.lineTo(W * from, H * 0.7)
        }, true)(ctx, W, H)
      shape((c) => {
        c.moveTo(W * 0.36, H * 0.74)
        for (const [x, dy] of [[0.42, 0.9], [0.46, 0.8], [0.5, 0.98], [0.54, 0.8], [0.58, 0.9], [0.64, 0.74]])
          c.lineTo(W * x, H * dy)
      }, true)(ctx, W, H)
    })
    // it climbs away, leaving a trail, into the stars
    paint(y, 7.1, 2.4, 700, 3600, 0.08, shape((c, W, H) => {
      c.moveTo(4, H - 4)
      c.quadraticCurveTo(W * 0.75, H * 0.85, W - 6, 6)
    }))
    for (let i = 0; i < 45; i++) {
      note(y, 9.4 + Math.random() * 2.4, 0.07, 1800 + Math.random() * 2000, 0.16, [1], 30)
    }
    return y
  }

  // --- save ----------------------------------------------------------------------------------------------

  function save(name, y) {
    let peak = 0
    for (const v of y) peak = Math.max(peak, Math.abs(v))
    const lines = ['time_s,signal']
    for (let i = 0; i < y.length; i++) lines.push(`${(i / FS).toFixed(6)},${((0.9 * y[i]) / peak).toFixed(5)}`)
    const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    console.log(`${name}: ${y.length.toLocaleString()} rows, ${(y.length / FS).toFixed(0)} s`)
  }

  ;[
    ['sound_message.csv', message],
    ['sound_doodles.csv', doodles],
    ['sound_launch.csv', launch],
  ].forEach(([name, make], i) => setTimeout(() => save(name, make()), i * 600))
})()
