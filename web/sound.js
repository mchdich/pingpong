// A small bank of synthesized arcade cues. Only the raw noise is stored.
export class Sound {
  unlock() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!Audio) return
    if (!this.ctx || this.ctx.state === 'closed') {
      try {
        const c = this.ctx = new Audio({ latencyHint: 'interactive' })
        this.out = c.createGain()
        this.out.gain.value = this.muted ? 0 : .29
        // Leave headroom for simultaneous hits. Only peaks above .75 bend.
        const limiter = c.createWaveShaper()
        limiter.curve = Float32Array.from({ length: 513 }, (_, i) => {
          const x = (i - 256) / 128
          const peak = Math.abs(x) - .75
          return peak <= 0 ? x : Math.sign(x) * (.75 + .25 * Math.tanh(peak * 4))
        })
        this.out.connect(limiter).connect(c.destination)
        this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
        const samples = this.noise.getChannelData(0)
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
      } catch {
        this.ctx = null
        return
      }
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {})
  }

  mute(value) {
    this.muted = value
    if (this.ctx) this.out.gain.setTargetAtTime(value ? 0 : .29, this.ctx.currentTime, .008)
  }

  play(name, pan = 0, power = .5, kind = 'straight') {
    const c = this.ctx
    if (!c || this.muted || c.state !== 'running') return
    const now = c.currentTime + .004
    const force = Math.min(1, Math.max(name === 'power' ? .9 : name === 'heavy' ? .7 : 0, power))
    const pitch = (.96 + Math.random() * .08) * (1.13 - force * .22)
    const drive = .71 + .47 * force
    const hook = kind === 'hook', lift = kind === 'uppercut'
    const body = kind === 'body' || name === 'body'

    // Pan the whole layered sound together. The glove starts out wide,
    // passes the listener, then comes in towards contact at the centre.
    let bus = this.out
    if (pan && c.createStereoPanner) {
      const side = Math.max(-.88, Math.min(.88, pan))
      bus = c.createStereoPanner()
      bus.connect(this.out)
      bus.pan.setValueAtTime(side, now)
      if (name === 'swing') {
        bus.pan.linearRampToValueAtTime(side * (hook ? -.62 : .13), now + (hook ? .255 : .185))
      } else if (name === 'dodge') {
        bus.pan.linearRampToValueAtTime(-side, now + .18)
      }
    }

    // Sweep an oscillator or a band of noise through a short attack and decay.
    const layer = (wave, from, to, level, length, delay = 0, attack = .002, q = .8, sweep = 0) => {
      const start = now + delay, end = start + length
      const envelope = c.createGain()
      const a = envelope.gain
      a.setValueAtTime(0, start)
      a.linearRampToValueAtTime(level, start + attack)
      a.exponentialRampToValueAtTime(level * .32, start + attack + (length - attack) * .34)
      a.exponentialRampToValueAtTime(.0001, end)
      envelope.connect(bus)

      const noise = wave === 'noise'
      const source = noise ? c.createBufferSource() : c.createOscillator()
      const voice = noise ? c.createBiquadFilter() : source
      if (noise) {
        source.buffer = this.noise
        voice.type = 'bandpass'
        voice.Q.value = q
        source.connect(voice)
      } else source.type = wave
      voice.frequency.setValueAtTime(from, start)
      voice.frequency.exponentialRampToValueAtTime(to, start + length * (sweep || (noise ? .85 : .45)))
      voice.connect(envelope)
      if (noise) source.start(start, Math.random() * .5)
      else source.start(start)
      source.stop(end)
    }
    const chime = (notes, spacing, volume) => {
      notes.forEach((hz, i) => {
        const at = spacing * i
        const length = i === notes.length - 1 ? .45 : .19
        layer('triangle', hz * .98, hz, volume, length, at, .006)
        layer('sine', hz * 2.01, hz * 2, volume * .28, length * .65, at + .012)
      })
    }

    switch (name) {
      case 'click':
        layer('triangle', 1100, 560, .25, .063)
        layer('noise', 4600, 1800, .22, .044)
        break
      case 'tick':
        layer('sine', 820, 480, .42, .107)
        layer('triangle', 1560, 1480, .16, .087)
        layer('noise', 3100, 1200, .32, .062)
        break
      case 'bell':
        // Two mallet strikes and inharmonic, gradually fading metal resonances.
        for (const at of [0, .17]) {
          layer('noise', 3800, 1300, .38, .055, at)
          for (const [hz, gain, duration] of [[660, .21, 1.3], [966, .18, 1.04],
            [1324, .12, .76], [1910, .08, .5], [3031, .05, .34]]) {
            layer('sine', hz, hz, gain, duration, at)
          }
        }
        break
      case 'swing': {
        // Cloth rustle, moving air, then the short whistle at peak speed.
        // Uppercuts rise, hooks sweep wider, body shots stay low and dry.
        const time = hook ? .154 : lift ? .143 : body ? .113 : .104
        const crest = (lift ? 2550 : body ? 1070 : hook ? 1820 : 2130) * (.76 + .45 * force)
        layer('noise', 950 * pitch, 310, .25 * drive, time * 1.21, 0, .018, .59)
        layer('noise', 200 * pitch, crest, .73 * drive, time * 1.88, 0, time, 1.15, .59)
        layer('noise', crest, lift ? 3390 : 420, .44 * drive, .13, time * .72, .029, 1.5)
        layer('noise', 590, 132 * pitch, .65 * drive, .15, time * .81, .027, 1.27)
        if (force > .58 || hook) layer('noise', 3750, 860, .19 * drive, .10, time, .009, .6)
        break
      }
      case 'dodge':
        layer('noise', 3400, 480, .46, .24, 0, .05)
        layer('noise', 720, 180, .52, .215, .025, .04)
        break
      case 'counter':
        // A quick rising fifth above the dodge whoosh.
        layer('triangle', 550, 740, .23, .092, 0, .006)
        layer('sine', 1080, 1109, .24, .19, .052, .004)
        layer('sine', 2218, 2218, .064, .109, .055)
        break
      case 'block': {
        // The cuff arrests the glove. Short, inharmonic resonances ring
        // out of the metal behind it and stop as the guard pulls away.
        layer('noise', 4680, 1170, .69 * drive, .054, 0, .001, .54)
        layer('triangle', 398 * pitch, 121 * pitch, .37 * drive, .117, .002, .003, 0, .3)
        layer('noise', 1250, 280, .63 * drive, .141, .012, .004, .72)
        const note = 756 * pitch
        layer('sine', note * 1.01, note, .21 * drive, .26 + .14 * force, .006)
        layer('sine', note * 1.62, note * 1.61, .145 * drive, .285, .009)
        layer('sine', note * 2.72, note * 2.7, .11 * drive, .175, .003)
        layer('sine', note * 4.21, note * 4.2, .062 * drive, .084, .005)
        layer('noise', 740, 210, .38 * drive, .095, .059, .005, .68)
        break
      }
      case 'body': {
        // A hollow double thump through the chest plate. Keep a second
        // octave for laptop speakers that roll off the low fundamental.
        layer('noise', 2240, 510, .68 * drive, .066, 0, .001, .6)
        layer('sine', 157 * pitch, 52 * pitch, .71 * drive, .31, .001, .003, 0, .17)
        layer('triangle', 321 * pitch, 123 * pitch, .35 * drive, .137, .005, .003, 0, .27)
        layer('noise', 647 * pitch, 160, .87 * drive, .23, .009, .004, .68)
        layer('sine', 153 * pitch, 83 * pitch, .27 * drive, .173, .056, .007, 0, .26)
        layer('noise', 936 * pitch, 285, .55 * drive, .252, .057, .013, .84)
        break
      }
      case 'power':
      case 'hit':
      case 'heavy':
      case 'hurt': {
        const hurt = name === 'hurt'
        const tone = pitch * (hurt ? .82 : lift ? .92 : hook ? .94 : 1)
        // Sharp leather slap followed by the lower, heavier compression.
        layer('noise', (hurt ? 1990 : 5000) * pitch, 890, .77 * drive, .061, 0, .001, .55)
        layer('triangle', 436 * tone, 146 * tone, .34 * drive, .106, .002, .002, 0, .24)
        layer('sine', 218 * tone, 74 * tone, .63 * drive, .174 + force * .115, .005, .003, 0, .21)
        layer('noise', 1340 * pitch, 282, .84 * drive, .138, .008, .003, .71)
        layer('noise', 760 * tone, 168, .54 * drive, .18, .018, .011, .67)
        if (force >= .65 || hurt) {
          layer('triangle', 247 * tone, 99 * tone, .29 * drive, .17, .037, .004, 0, .32)
          layer('noise', 1860 * tone, 356, .5 * drive, .214, .047, .006, .82)
        }
        if (name === 'power') {
          layer('noise', 3270, 1460, .37, .064, .019, .001, .64)
          layer('sine', 615 * tone, 489 * tone, .096, .143, .027)
        }
        break
      }
      case 'join': chime([523, 784, 1047], .068, .23); break
      case 'combo': chime([1047, 1319, 1568], .045, .19); break
      case 'win':
        chime([523, 659, 784, 1047, 1319], .103, .3)
        chime([262, 330, 392, 523, 784], .103, .2)
        break
      case 'loss': chime([392, 370, 330, 262, 196], .15, .31); break
    }
  }
}
