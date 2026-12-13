import { Bout } from './bout.js'
import { Bot } from './bot.js'

// Local matches use the same referee and events as a private room. Simulate
// at input time, then refresh the opponent and scoreboard at most 30 Hz.
export class Solo {
  constructor(emit, clock = () => performance.now()) {
    this.emit = emit
    this.clock = clock
    this.duration = 60000
    this.last = -Infinity
    this.paused = false
    this.offset = 0
    this.bout = new Bout(clock(), emit, { duration: this.duration })
    this.bot = new Bot(this.bout)
  }

  pause(value) {
    if (value === this.paused) return
    this.paused = value
    if (value) this.pausedAt = this.clock()
    else this.offset += this.clock() - this.pausedAt
  }

  pose(pose) {
    this.input = pose
    if (this.paused || this.bout.over) return
    const now = this.clock() - this.offset
    this.bout.tick(now)
    this.bout.pose(0, pose, now, !!pose.rig)
  }

  punch(hand, power, kind) {
    if (this.paused || this.bout.over) return
    const now = this.clock() - this.offset
    this.bout.tick(now)
    this.bout.punch(0, hand, now, power, kind, !!this.input?.rig)
  }

  frame() {
    if (this.paused || this.bout.over) return
    const now = this.clock() - this.offset
    if (now - this.last < 1000 / 30 - 1) return
    this.last = now
    this.bout.tick(now)
    if (this.bout.over) return
    // Held keys remain active until keyup. Camera data expires normally.
    if (this.input && !this.input.rig) this.bout.pose(0, this.input, now)
    this.bot.tick(now)
    if (!this.bout.over) this.emit(this.bout.snapshot(now))
  }
}
