// Keep the simulation clock and input events independent of drawing speed.
const densities = [3, 2, 1.5, 1.25]

export class FrameBudget {
  constructor(device = {}) {
    this.constrained = device.hardwareConcurrency <= 4 || device.deviceMemory <= 4
    this.best = this.level = this.constrained ? 1 : 0
    this.reset()
  }

  get lite() { return this.level > 0 }
  get density() { return densities[this.level] }

  reset() {
    this.last = 0
    this.elapsed = this.count = this.stalls = this.thirty = this.healthy = 0
  }

  sample(now) {
    const dt = now - this.last
    if (!this.last || dt > 500) {
      this.reset()
      this.last = now
      return
    }
    this.last = now
    this.count++
    this.elapsed += dt
    if (dt > 28) this.stalls++
    if (Math.abs(dt-1000/30) < 1.25) this.thirty++
    if (this.elapsed < 1000) return
    // A display or browser capped at 30 Hz can deliver perfectly even
    // frames. Try one drop, but don't keep halving the image for no gain.
    if (this.thirty >= this.count-1 && this.elapsed / this.count < 34.7 && this.level >= 1) {
      if (++this.healthy >= 5 && this.level > 1) {
        this.level--
        this.healthy = 0
      }
    } else if (this.elapsed > this.count * 22 || this.stalls > 6) {
      this.level = Math.min(this.level + 1, densities.length - 1)
      this.healthy = 0
    } else if (this.elapsed < this.count * 18.5 && this.stalls < 3) {
      // Restore one step at a time so a brief idle period cannot cause
      // repeated expensive canvas resizes on a busy laptop.
      if (++this.healthy >= 6 && this.level > this.best) {
        this.level--
        this.healthy = 0
      }
    } else {
      this.healthy = 0
    }
    this.elapsed = this.count = this.stalls = this.thirty = 0
  }
}

export class CameraPacer {
  next = -Infinity
  cost = 0
  samples = 0

  record(ms) {
    // Exclude model startup, shader compilation and isolated stalls.
    if (++this.samples <= 3) return
    this.cost += .15 * (Math.min(ms, 150) - this.cost)
  }

  due(time, fallback, lite, idle) {
    if (time < this.next - 3) return false
    // Leave about half of the main thread available when workers are missing.
    // A dedicated worker can afford a higher duty cycle and a faster floor.
    const period = fallback
      ? Math.max(50, Math.min(100, this.cost * 1.7))
      : Math.max(1000 / (lite ? 24 : 30), Math.min(1000 / 15, this.cost / .7))
    const interval = idle ? Math.max(period, 100) : period
    // Carry fractional frames forward (e.g. 24 Hz on a 30 Hz camera), but
    // never catch up with a burst after suspension or a missed deadline.
    this.next = (this.next <= time - interval ? time : this.next) + interval
    return true
  }
}
