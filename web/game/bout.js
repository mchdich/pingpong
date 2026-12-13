// One referee for private matches and local practice. Times are monotonic
// milliseconds supplied by the host. Clients never choose contact or damage.
import { duration, glove, sweep } from './physics.js'

const punches = {
  l: { damage: 9, cost: 13, blockCost: 19 },
  r: { damage: 14, cost: 20, blockCost: 27 },
}
const hands = ['l', 'r']
const kinds = ['straight', 'hook', 'uppercut', 'body']
const neutral = { x: 0, y: 0, guard: 0, lx: .25, ly: .45, rx: .75, ry: .45 }
const poseKeys = Object.keys(neutral)
const round = n => Math.round(n * 100) / 100
const reach = (pose, hand) => pose.rig[hand === 'l' ? 8 : 13]

function fighter() {
  return {
    pose: neutral, expires: 0, history: [],
    hp: 100, stamina: 100, guardAt: 0, recoverAt: 0, counterUntil: 0,
    active: { l: null, r: null }, lock: { l: null, r: null },
    last: { l: -Infinity, r: -Infinity },
    stats: { hits: 0, thrown: 0, blocks: 0, dodges: 0, counters: 0 },
  }
}

function guard(f, now) {
  if (f.stamina < 12 || f.pose.guard < .62) return 0
  // Camera cover is restored as soon as the hands actually come back.
  if (f.pose.rig) return Number(f.pose.rig[8] < .68 && f.pose.rig[13] < .68)
  return Number(now >= f.guardAt)
}

function defense(f, now) {
  const cover = guard(f, now)
  return f.pose.guard === cover ? f.pose : { ...f.pose, guard: cover }
}

function recover(f, from, to) {
  const dt = Math.max(0, to - Math.max(from, f.recoverAt))
  const rate = f.pose.guard >= .62 ? 4 : 20
  f.stamina = Math.min(100, f.stamina + rate * dt / 1000)
}

// Evaluate a single segment in the attacker's reference frame. Retraction
// can't score. A near miss can still turn into a hit later in a hook's arc.
function trace(shot, to, defender, minFraction = 0) {
  const { from, previous } = shot
  shot.from = to
  shot.previous = defender
  const dx = to[0]-from[0], dy = to[1]-from[1], dz = to[2]-from[2]
  const distance = Math.hypot(dx, dy, dz)
  if (distance < .001 || dz > Math.max(.025, distance*.4)) return
  const hit = sweep(from, to, defender, previous)
  if (hit && hit.t >= minFraction) return hit
  if (to[2] < shot.closest[2]) {
    shot.closest = to
    shot.direction = [dx/distance, dy/distance, dz/distance]
  }
  // Only award a dodge if the path would have connected at rest. The
  // neutral target is never used to steer a glove or to award a hit.
  if (!shot.dodge) {
    const dodge = sweep(from, to, neutral)
    if (dodge && dodge.t >= minFraction) shot.dodge = dodge
  }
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
    if (this.over || !poseKeys.every(key => Number.isFinite(data[key]))) return
    const f = this.fighters[by]
    const pose = {}
    for (const key of poseKeys) {
      pose[key] = round(Math.max(key === 'x' ? -1 : 0, Math.min(1, data[key])))
    }
    if (camera) {
      if (data.rig?.length !== 16) return
      // Local practice can reuse a landmark buffer. Preserve each observation.
      pose.rig = Array.from(data.rig)
      if (!pose.rig.every(Number.isFinite)) return
    }
    f.pose = pose
    f.expires = now + 600
    if (!camera) {
      f.history.length = 0
      f.lock.l = f.lock.r = null
      return
    }

    const defender = defense(this.fighters[1-by], now)
    // The detector often recognizes a punch on the very frame it lands.
    // Record both bodies so a late trigger can test that exact movement.
    const history = f.history
    history.push({ at: now, pose, defender })
    while (history.length > 14 || history[0].at < now-220) history.shift()
    for (const hand of hands) {
      const lock = f.lock[hand]
      if (!lock) continue
      const extension = reach(pose, hand)
      lock.peak = Math.max(lock.peak, extension)
      const returned = lock.peak-extension >= .18 || (extension < .36 && now-lock.start >= 155)
      if (returned) f.lock[hand] = null
      const shot = f.active[hand]
      if (!shot?.camera) continue
      if (returned) this.resolve(shot, null, now)
      else {
        const contact = trace(shot, glove(pose, hand), defender)
        if (contact) this.resolve(shot, contact, now)
      }
      if (this.over) return
    }
  }

  punch(by, hand, now, velocity, kind = 'straight', requiresRig = false) {
    if (this.over || now < this.bell || now >= this.deadline || !hands.includes(hand)) return
    const f = this.fighters[by], spec = punches[hand]
    // A dropped or expired camera stream must never create a keyboard arc.
    if (requiresRig && !f.pose.rig) return
    if (f.active[hand] || f.lock[hand] || f.stamina < spec.cost ||
        now-f.last[hand] < 380 || now-Math.max(f.last.l, f.last.r) < 200) return
    if (!kinds.includes(kind)) kind = 'straight'
    const power = Number.isFinite(velocity) ? round(Math.min(1, Math.max(0, velocity))) : .5
    const camera = !!f.pose.rig
    const delay = camera ? 360 : duration(hand, kind)
    const counter = now < f.counterUntil
    const packet = { type: 'punch', by, hand, delay, power, counter, kind }
    f.counterUntil = 0
    f.last[hand] = now
    f.guardAt = now + delay + 50
    f.recoverAt = now + delay + 100
    f.stamina -= spec.cost
    f.stats.thrown++
    // Include one preceding sample for low frame-rate cameras. A sweep
    // straddling the 90 ms boundary is eligible only after that boundary.
    const cutoff = Math.max(now-90, this.bell)
    const recent = camera ? f.history.filter(s => s.at >= Math.max(now-220, this.bell)) : []
    const first = recent.findIndex(sample => sample.at >= cutoff)
    const start = first === -1 ? recent.length : Math.max(0, first-1)
    const from = glove(recent[start]?.pose || defense(f, now), hand, packet, 0)
    const shot = f.active[hand] = {
      ...packet, start: now, camera, from, closest: from, direction: [0, 0, -1],
      previous: recent[start]?.defender || defense(this.fighters[1-by], now),
    }
    this.emit(packet)
    if (!camera) return

    // After contact the glove stays latched until it is pulled back, even
    // across many pose packets. The other hand remains free to follow up.
    f.lock[hand] = { peak: reach(f.pose, hand), start: now }
    for (let i = start+1; i < recent.length; i++) {
      const sample = recent[i], before = recent[i-1].at
      const minFraction = before < cutoff ? (cutoff-before) / (sample.at-before) : 0
      const contact = trace(shot, glove(sample.pose, hand), sample.defender, minFraction)
      if (contact) return this.resolve(shot, contact, now)
    }
  }

  resolve(shot, hit, at) {
    const { by, hand, kind, power, counter } = shot
    const attacker = this.fighters[by], target = this.fighters[1-by]
    attacker.active[hand] = null
    const { zone, point, direction } = hit || shot.dodge || {
      zone: shot.closest[1] > 1.5 ? 'head' : 'body', point: shot.closest, direction: shot.direction,
    }
    const spec = punches[hand]
    let damage = 0, result
    if (!hit) {
      result = shot.dodge ? 'dodge' : 'miss'
      if (shot.dodge) {
        target.stats.dodges++
        target.counterUntil = at + 1400
      }
    } else if (zone === 'guard') {
      target.stamina = Math.max(0, target.stamina - Math.round(spec.blockCost * (.7 + .6*power)))
      target.recoverAt = Math.max(target.recoverAt, at + 450)
      target.stats.blocks++
      result = 'block'
    } else {
      attacker.stats.hits++
      if (counter) attacker.stats.counters++
      damage = Math.round(spec.damage * (.6 + .8*power) * (zone === 'body' ? .8 : 1)) + (counter ? 4 : 0)
      if (zone === 'body') target.stamina = Math.max(0, target.stamina - Math.round(5 + 5*power))
      target.counterUntil = 0
      result = 'hit'
    }
    damage = Math.min(target.hp, damage)
    target.hp -= damage
    this.emit({ type: 'impact', elapsed: Math.round(at - shot.start), by, hand, result, damage, power, counter, kind, zone, point, direction })
    if (!target.hp) this.finish(by, 'ko', at)
  }

  advance(until) {
    for (const f of this.fighters) {
      let from = this.last
      if (f.expires && f.expires <= until) {
        recover(f, from, f.expires)
        from = Math.max(from, f.expires)
        f.pose = neutral
        f.history.length = 0
        f.lock.l = f.lock.r = null
        f.expires = 0
      }
      recover(f, from, until)
    }
    this.last = until
  }

  tick(now) {
    if (this.over || now < this.bell) return
    const until = Math.min(now, this.deadline)
    // Keyboard gloves follow the same curved paths as the renderer. Small
    // segments also preserve those arcs when a timer callback arrives late.
    while (this.last < until) {
      let next = until
      for (const f of this.fighters) for (const hand of hands) {
        const shot = f.active[hand]
        if (!shot) continue
        next = Math.min(next, shot.start + shot.delay)
        if (!shot.camera) next = Math.min(next, this.last + 10)
      }
      const from = this.last
      this.advance(next)
      const contacts = []
      for (const f of this.fighters) for (const hand of hands) {
        const shot = f.active[hand]
        if (!shot) continue
        if (!shot.camera) {
          const to = glove(defense(f, next), hand, shot, next-shot.start)
          const hit = trace(shot, to, defense(this.fighters[1-shot.by], next))
          if (hit) {
            contacts.push({ shot, hit, at: from + hit.t*(next-from) })
            continue
          }
        }
        if (next >= shot.start + shot.delay) contacts.push({ shot, hit: null, at: next })
      }
      if (contacts.length > 1) contacts.sort((a,b) => a.at-b.at)
      for (const { shot, hit, at } of contacts) {
        this.resolve(shot, hit, at)
        if (this.over) return
      }
    }
    if (until >= this.deadline) {
      const [a,b] = this.fighters
      this.finish(a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1, 'time', until)
    }
  }

  snapshot(now) {
    const before = now < this.bell
    return {
      type: 'state', phase: this.over ? 'over' : before ? 'countdown' : 'fight',
      ms: this.over ? 0 : Math.ceil(Math.max(0, (before ? this.bell : this.deadline) - now)),
      players: this.fighters.map(f => {
        const { rig, ...pose } = f.pose
        return {
          ...pose, camera: !!rig, guard: guard(f, now), hp: f.hp, stamina: Math.floor(f.stamina),
          counterMs: Math.max(0, Math.ceil(f.counterUntil - now)), ...f.stats,
        }
      }),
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
