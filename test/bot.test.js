import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bout } from '../web/game/bout.js'
import { Bot } from '../web/game/bot.js'

function simulate(seed, mode = 'idle', hz = 30) {
  const random = () => (seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 2**32
  const punches = [], impacts = [], moves = []
  let result, now
  const bout = new Bout(0, packet => {
    if (packet.type === 'punch' && packet.by === 1) punches.push({ ...packet, at:now-bout.bell })
    if (packet.type === 'impact') impacts.push(packet)
    if (packet.type === 'end') result = { ...packet, at:now-bout.bell }
  })
  const bot = new Bot(bout, random)
  for (let i = 0; i <= hz*63 && !bout.over; i++) {
    now = i*1000/hz
    bout.tick(now)
    const frame = i-hz*3
    if (frame >= 0) {
      if (mode === 'cover') bout.pose(0, { x:0, y:0, guard:1, lx:.25, ly:.1, rx:.75, ry:.1 }, now)
      if (mode === 'player' && frame%33 === 0) bout.punch(0, frame%66 === 0 ? 'l' : 'r', now, .5)
    }
    bot.tick(now)
    if (frame >= 0) moves.push({ ...bout.fighters[1].pose, at:now-bout.bell })
  }
  bot.tick(now+4000)
  assert.equal(punches.length, result.players[1].thrown)
  return { punches, impacts, moves, result }
}

test('a visible opening load leads to a jab, then combinations separated by breaks', () => {
  const kinds = new Set()
  let combos = 0
  for (const hz of [15, 30, 60]) for (let i = 1; i <= 8; i++) {
    const { punches, moves, result } = simulate(i*101321, 'idle', hz)
    assert.equal(result.reason, 'ko')
    assert.equal(result.winner, 1)
    assert.ok(result.at > 10000 && result.at < 30000)
    assert.equal(punches[0].hand, 'l')
    assert.equal(punches[0].kind, 'straight')
    assert.ok(punches[0].at >= 1400)
    assert.ok(moves.some(m => m.at < punches[0].at && m.x < -.3))
    let previous = 0, combo = false
    for (const shot of punches) {
      kinds.add(shot.kind)
      const gap = shot.at-previous
      assert.ok(gap >= 440 && gap < 3300)
      if (gap < 700) {
        assert.equal(combo, false)
        combos++
      }
      combo = gap < 700
      previous = shot.at
    }
  }
  assert.ok(combos > 0)
  assert.deepEqual(kinds, new Set(['straight','hook','uppercut','body']))
})

test('regular alternating punches can win, while the CPU can block, slip and counter', () => {
  const rounds = Array.from({ length:12 }, (_,i) => simulate((i+1)*101321, 'player'))
  assert.ok(rounds.some(({ result }) => result.reason === 'ko' && result.winner === 0))
  const events = rounds.flatMap(round => round.impacts)
  assert.ok(events.some(e => e.by === 0 && e.result === 'block'))
  assert.ok(events.some(e => e.by === 0 && e.result === 'dodge'))
  assert.ok(events.some(e => e.by === 1 && e.counter && e.result === 'hit'))
  for (const { moves } of rounds) {
    assert.ok(moves.filter(m => m.at < 120).every(m => m.guard === 0 && Math.abs(m.x) < .5))
  }
})

test('sustained cover provokes more low punches without changing the rules for damage', () => {
  let underGuard = 0, ordinary = 0
  for (let i = 1; i <= 8; i++) {
    const { punches, impacts } = simulate(i*101321, 'cover')
    const idle = simulate(i*101321)
    const low = list => list.slice(0,8).filter(s => s.kind === 'body').length
    underGuard += low(punches)
    ordinary += low(idle.punches)
    assert.ok(impacts.some(e => e.result === 'block' && e.damage === 0))
  }
  assert.ok(underGuard > ordinary)
})
