// The CPU uses the same pose and punch inputs as a keyboard player. It reads
// visible movement and the previous punch, never future collision results.
const neutral = { x:0, y:0, guard:0, lx:.25, ly:.45, rx:.75, ry:.45 }
const clamp = n => Math.min(1, Math.max(0, n))
const other = hand => hand === 'l' ? 'r' : 'l'

export class Bot {
  constructor(bout, random = Math.random) {
    this.bout = bout
    this.random = random
    this.next = bout.bell + 1400 + random()*420
    this.lastTick = bout.bell
    this.lastSeen = this.lastCounter = this.canDefend = -Infinity
    this.turn = 0
    this.coverHabit = 0
    this.leanHabit = 0
  }

  defend(start, duration, cover) {
    const r = this.random()
    this.defense = {
      start, end:start+duration, guard:r < cover,
      x:r < cover ? 0 : this.random() < .5 ? -1 : 1,
      duck:r >= cover && this.random() < .38,
    }
  }

  observe(now, me, rival) {
    // A sustained high guard invites low punches. Leaning repeatedly to one
    // side opens a hook. Commit before the windup so the player can bait it.
    const weight = 1 - Math.exp(-(now-this.lastTick)/980)
    this.lastTick = now
    const high = Number(rival.pose.guard >= .62 || rival.pose.y > .63)
    this.coverHabit += (high-this.coverHabit)*weight
    this.leanHabit += (rival.pose.x-this.leanHabit)*weight

    const seen = Math.max(rival.last.l, rival.last.r)
    if (seen > this.lastSeen) {
      this.lastSeen = seen
      if (now >= this.canDefend && this.next-now > 530 && this.random() < .71) {
        // Even a successful read takes time. Quick jabs can beat this cover.
        this.defend(now+124+this.random()*105, 365+this.random()*165, me.stamina > 33 ? .54 : 0)
        this.canDefend = now+720
      }
    }

    if (me.counterUntil > now && me.counterUntil !== this.lastCounter) {
      this.lastCounter = me.counterUntil
      if (!this.plan && me.stamina >= 25 && this.random() < .82) {
        this.next = Math.min(this.next, now+560+this.random()*170)
      }
    }
  }

  choose(now, me) {
    let hand = this.turn && this.random() < .43 ? 'r' : 'l'
    let kind = 'straight'
    if (this.turn) {
      const r = this.random()
      if (Math.abs(this.leanHabit) > .5 && r < .63) {
        kind = 'hook'
        hand = this.leanHabit > 0 ? 'l' : 'r'
      } else if (r < .12 + .55*this.coverHabit) kind = 'body'
      else if (r > .83) kind = 'uppercut'
      else if (r > .59) kind = 'hook'
    }
    if (me.stamina < 22) hand = 'l'
    const power = this.turn ? .32 + this.random()*.43 : .34
    this.plan = { hand, kind, power, wind:Math.max(1, this.next-now) }
  }

  swing(now, me) {
    const { hand, kind, power, follow } = this.plan
    this.plan = null
    this.defense = null
    this.bout.punch(1, hand, now, power, kind)
    if (me.last[hand] !== now) {
      this.next = now+1100
      return
    }
    this.turn++
    const random = this.random
    if (!follow && this.turn > 1 && me.stamina > 38 && random() < .29) {
      this.next = now + 445 + random()*140
      this.plan = {
        hand:other(hand), kind:kind === 'straight' ? 'hook' : 'straight',
        power:.33+random()*.29, wind:245, follow:true,
      }
    } else {
      // Pause after a combination or a tiring exchange. Leave enough time for
      // a player to counter even if they only just noticed the windup.
      const tired = me.stamina < 35
      this.next = now + 1540 + random()*980 + (follow || tired ? 525 : 0)
      if (random() < .51) this.defend(now+540, 340+random()*250, tired ? 0 : .47)
    }
    this.canDefend = now+390
  }

  tick(now) {
    const b = this.bout
    if (b.over || now < b.bell || now >= b.deadline) return
    const [rival, me] = b.fighters
    this.observe(now, me, rival)
    if (!this.plan && this.next-now <= 465) this.choose(now, me)

    const t = (now-b.bell)/1000
    let x = .19*Math.sin(2.8*t) + .09*Math.sin(5.4*t)
    let y = .07 + .06*Math.cos(4.2*t)
    let guard = 0
    const defense = this.defense
    if (defense && now >= defense.start && now < defense.end) {
      const shift = clamp(Math.min((now-defense.start)/88, (defense.end-now)/138))
      if (defense.guard) guard = 1
      else if (defense.duck) y += (1-y)*shift
      else x += (defense.x-x)*shift
    }

    if (this.plan) {
      const { wind, hand, kind } = this.plan
      const load = Math.sin(Math.PI * clamp((this.next-now)/wind))
      x += (hand === 'l' ? -.39 : .39)*load
      y += (kind === 'body' || kind === 'uppercut' ? .44 : .19)*load
      if (this.next-now < 205) guard = 0
    }
    b.pose(1, { ...neutral, x, y, guard }, now)
    if (this.plan && now >= this.next) this.swing(now, me)
  }
}
