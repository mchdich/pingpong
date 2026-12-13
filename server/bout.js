// All times use the server's monotonic clock, in milliseconds.
const punches = {
  l: { delay: 410, damage: 9, cost: 13, blockCost: 19 },
  r: { delay: 490, damage: 14, cost: 20, blockCost: 27 },
}
const neutral = { x: 0, y: 0, guard: 0, lx: .25, ly: .45, rx: .75, ry: .45 }
const poseKeys = Object.keys(neutral)
const round = n => Math.round(n * 100) / 100

function fighter() {
  return {
    pose: { ...neutral }, hp: 100, stamina: 100, readyAt: 0, recoverAt: 0,
    zone: 'center', movedAt: 0, expires: 0, pending: null, counterUntil: 0,
    stats: { hits: 0, thrown: 0, blocks: 0, dodges: 0, counters: 0 },
  }
}

function move(f, data, now, camera = false) {
  f.camera = camera
  for (const key of poseKeys) {
    f.pose[key] = round(Math.max(key === 'x' ? -1 : 0, Math.min(1, data[key])))
  }
  // A smaller release threshold keeps tracking noise from restarting a dodge.
  const { x, y } = f.pose
  let zone = 'center'
  if (y >= .52 || (f.zone === 'duck' && y > .32)) zone = 'duck'
  else if (x >= .56 || (f.zone === 'right' && x > .35)) zone = 'right'
  else if (x <= -.56 || (f.zone === 'left' && x < -.35)) zone = 'left'
  if (zone !== f.zone) {
    f.zone = zone
    f.movedAt = now
  }
}

function guard(f, now) {
  return f.stamina >= 12 && now >= f.readyAt && f.pose.guard >= .62 ? 1 : 0
}

function recover(f, from, to) {
  const dt = Math.max(0, to - Math.max(from, f.recoverAt))
  const rate = f.pose.guard >= .62 ? 4 : 20
  f.stamina = Math.min(100, f.stamina + rate * dt / 1000)
}

export class Bout {
  constructor(now, emit, { countdown = 3000, duration = 60000 } = {}) {
    this.emit = emit
    this.fighters = [fighter(), fighter()]
    this.bell = this.last = now + countdown
    this.deadline = this.bell + duration
    this.over = false
  }

  pose(by, data, now, camera = false) {
    const f = this.fighters[by]
    if (!poseKeys.every(key => Number.isFinite(data[key]))) return
    move(f, data, now, camera)
    f.expires = now + 600
  }

  punch(by, hand, now, velocity) {
    if (this.over || now < this.bell || now >= this.deadline || (hand !== 'l' && hand !== 'r')) return
    const f = this.fighters[by], target = this.fighters[1 - by]
    const spec = punches[hand]
    if (f.pending || now < f.readyAt || f.stamina < spec.cost) return
    // The camera measures relative hand speed. Only the server converts
    // that sample to damage. Keyboard and older clients get a medium strike.
    const power = Number.isFinite(velocity) ? round(Math.min(1, Math.max(0, velocity))) : .5
    const counter = now < f.counterUntil
    f.counterUntil = 0

    // Lock aim at wind-up. A slight lead-in allows dodging on anticipation.
    // Staying leaned over permanently just gives the opponent a new target.
    const zone = now - target.movedAt <= 250 ? 'center' : target.zone
    const aimX = zone === 'center' ? 0 : target.pose.x
    const aimY = zone === 'center' ? 0 : target.pose.y
    // A camera player is already extending their actual arm when the
    // detector fires. Preserve a short reaction window for the defender.
    const delay = f.camera ? (hand === 'l' ? 300 : 350) : spec.delay
    f.pending = { by, hand, at: now + delay, zone, power, counter }
    f.readyAt = f.recoverAt = f.pending.at + (f.camera ? 85 : 140)
    f.stamina -= spec.cost
    f.stats.thrown++
    this.emit({ type: 'punch', by, hand, delay, aimX, aimY, power, counter })
  }

  impact({ by, hand, at, zone, power, counter }) {
    const attacker = this.fighters[by], target = this.fighters[1 - by]
    attacker.pending = null
    const spec = punches[hand]
    let damage = 0, result
    if (target.expires && zone !== target.zone) {
      target.stats.dodges++
      // Reward a timed dodge with one short window to strike back.
      target.counterUntil = at + 1400
      result = 'dodge'
    } else if (guard(target, at)) {
      target.stamina = Math.max(0, target.stamina - Math.round(spec.blockCost * (.7 + .6 * power)))
      target.recoverAt = Math.max(target.recoverAt, at + 450)
      target.stats.blocks++
      result = 'block'
    } else {
      attacker.stats.hits++
      if (counter) attacker.stats.counters++
      damage = Math.round(spec.damage * (.6 + .8 * power)) + (counter ? 4 : 0)
      target.counterUntil = 0
      result = 'hit'
    }
    damage = Math.min(target.hp, damage)
    target.hp -= damage
    this.emit({ type: 'impact', by, hand, result, damage, power, counter })
  }

  advance(until) {
    for (const f of this.fighters) {
      let from = this.last
      // A suspended camera or background tab must not maintain a defense.
      if (f.expires && f.expires <= until) {
        recover(f, from, f.expires)
        from = Math.max(from, f.expires)
        move(f, neutral, f.expires)
        f.expires = 0
      }
      recover(f, from, until)
    }
    this.last = until
  }

  tick(now) {
    if (this.over || now < this.bell) return
    const until = Math.min(now, this.deadline)
    const [a, b] = this.fighters
    // Resolve in strike order even if both attacks fall within one server tick.
    while (a.hp && b.hp) {
      const first = a.pending && (!b.pending || a.pending.at <= b.pending.at) ? a.pending : b.pending
      if (!first || first.at > until) break
      this.advance(first.at)
      this.impact(first)
    }
    this.advance(until)
    if (!a.hp || !b.hp || until >= this.deadline) {
      this.finish(a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1, !a.hp || !b.hp ? 'ko' : 'time', until)
    }
  }

  snapshot(now) {
    const before = now < this.bell
    return {
      type: 'state', phase: this.over ? 'over' : before ? 'countdown' : 'fight',
      ms: this.over ? 0 : Math.ceil(Math.max(0, (before ? this.bell : this.deadline) - now)),
      players: this.fighters.map(f => ({
        ...f.pose, camera: !!f.camera, guard: guard(f, now), hp: f.hp, stamina: Math.floor(f.stamina),
        counterMs: Math.max(0, Math.ceil(f.counterUntil - now)), ...f.stats,
      })),
    }
  }

  finish(winner, reason, now) {
    if (this.over) return
    this.over = true
    const final = this.snapshot(now)
    this.emit(final)
    this.emit({ type: 'end', winner, reason, players: final.players })
  }
}
