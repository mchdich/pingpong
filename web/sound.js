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

  play(name) {
    const c = this.ctx
    if (!c || this.muted || c.state !== 'running') return
    const now = c.currentTime + .004

    // Sweep an oscillator or a band of noise through a short attack and decay.
    const layer = (wave, from, to, level, length, delay = 0, attack = .002) => {
      const start = now + delay, end = start + length
      const envelope = c.createGain()
      const a = envelope.gain
      a.setValueAtTime(0, start)
      a.linearRampToValueAtTime(level, start + attack)
      a.exponentialRampToValueAtTime(level * .32, start + attack + (length - attack) * .34)
      a.exponentialRampToValueAtTime(.0001, end)
      envelope.connect(this.out)

      const noise = wave === 'noise'
      const source = noise ? c.createBufferSource() : c.createOscillator()
      const voice = noise ? c.createBiquadFilter() : source
      if (noise) {
        source.buffer = this.noise
        voice.type = 'bandpass'
        voice.Q.value = .8
        source.connect(voice)
      } else source.type = wave
      voice.frequency.setValueAtTime(from, start)
      voice.frequency.exponentialRampToValueAtTime(to, start + length * (noise ? .85 : .45))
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
      case 'swing':
        layer('noise', 340, 1400, .63, .32, .012, .16)
        layer('noise', 2100, 490, .32, .16, .15, .04)
        break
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
      case 'block':
        // Glove clap, padded stop, then a softer rebound.
        layer('noise', 2400, 620, .58, .078)
        layer('triangle', 324, 210, .41, .108, .003)
        layer('noise', 980, 360, .49, .125, .026)
        layer('sine', 462, 518, .2, .128, .033)
        break
      case 'power': {
        // A sharp snap followed by two staggered, descending impacts.
        const pitch = .96 + Math.random() * .08
        layer('noise', 5100, 1280, .75, .068, 0, .001)
        layer('triangle', 510 * pitch, 139 * pitch, .48, .12)
        layer('sine', 236 * pitch, 66 * pitch, .68, .27, .006)
        layer('noise', 1860, 335, .76, .19, .052)
        layer('triangle', 242 * pitch, 86 * pitch, .46, .21, .062)
        layer('sine', 1240, 612, .12, .174, .066)
        break
      }
      case 'hit':
      case 'heavy':
      case 'hurt': {
        const heavy = name !== 'hit', hurt = name === 'hurt'
        const pitch = (hurt ? .69 : heavy ? .83 : 1) * (.96 + Math.random() * .08)
        layer('sine', 204 * pitch, 65 * pitch, heavy ? .79 : .59, heavy ? .32 : .2)
        layer('triangle', 406 * pitch, 104 * pitch, .27, .117, .006)
        layer('noise', hurt ? 1450 : 4200, 840, heavy ? .84 : .65, .083, 0, .001)
        layer('noise', 990 * pitch, 270, .64, .14, .014)
        if (heavy) layer('noise', 1720 * pitch, 340, .51, .15, .037)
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
