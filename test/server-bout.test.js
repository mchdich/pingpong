import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bout } from '../server/bout.js'

const pose = { x: 0, y: 0, guard: 0, lx: .25, rx: .75, ly: .45, ry: .45 }

function setup(duration = 60000) {
  const packets = []
  const bout = new Bout(0, event => packets.push(event), { countdown: 3000, duration })
  function step(now, by, handOrPose, power) {
    bout.tick(now)
    if (typeof handOrPose === 'string') bout.punch(by, handOrPose, now, power)
    else if (handOrPose) bout.pose(by, { ...pose, ...handOrPose }, now)
    return bout.snapshot(now)
  }
  return { step, packets, impacts: () => packets.filter(e => e.type === 'impact') }
}

test('server owns countdown, wind-up, exhaustion, recovery and cooldown', () => {
  const { step, packets, impacts } = setup()
  assert.equal(step(2900, 0, 'l').phase, 'countdown')
  step(3000, 0, 'bad-hand')
  assert.equal(packets.length, 0)
  const a = step(3000, 0, 'r')
  assert.equal(a.players[0].stamina, 80)
  assert.equal(a.ms, 60000)
  step(3200, 0, 'l')
  assert.equal(step(3489).players[1].hp, 100)
  assert.equal(step(3490).players[1].hp, 86)
  step(3550, 0, 'l')
  assert.equal(packets.length, 2)
  for (let i = 1; i <= 5; i++) step(3000 + i * 630, 0, 'r')
  assert.equal(impacts().length, 5)
  assert.equal(step(6150).players[0].stamina, 0)
  assert.equal(step(11150).players[0].stamina, 100)
})

test('timed slips and ducks dodge, staying off center becomes targetable', () => {
  for (const offset of [{ x: -.6 }, { x: .6 }, { y: .63 }]) {
    const { step, impacts } = setup()
    step(3000, 0, 'l')
    step(3340, 1, offset)
    assert.equal(step(3410).players[1].dodges, 1)
    step(3620, 0, 'r')
    step(3930, 1, offset)
    step(4110)
    assert.deepEqual(impacts().map(e => e.result), ['dodge', 'hit'])
  }
})

test('guard absorbs damage, costs stamina, and expires if pose stops', () => {
  const { step, impacts } = setup()
  step(3000, 0, 'l')
  step(3250, 1, { guard: 1 })
  const block = step(3410).players[1]
  assert.equal(block.blocks, 1)
  assert.equal(block.hp, 100)
  assert.equal(block.stamina, 81)
  step(3600, 0, 'r')
  assert.equal(step(3850).players[1].guard, 0)
  assert.equal(step(4090).players[1].hp, 86)
  assert.deepEqual(impacts().map(e => e.result), ['block', 'hit'])
})

test('punching exposes the attacker, earlier of two due strikes resolves first', () => {
  const { step, impacts } = setup()
  step(3000, 0, 'r')
  step(3030, 1, 'l')
  step(3200, 1, { guard: 1 })
  const { players } = step(3500)
  assert.deepEqual(impacts().map(e => e.by), [1, 0])
  assert.deepEqual(players.map(p => p.hp), [91, 86])
})

test('a KO ends exactly once and no attacks resolve after the final bell', () => {
  const { step, packets } = setup()
  for (let i = 0; i < 10; i++) step(3000 + i * 2000, 1, 'r')
  step(71000)
  const ends = packets.filter(e => e.type === 'end')
  assert.equal(ends.length, 1)
  assert.equal(ends[0].winner, 1)
  assert.equal(ends[0].reason, 'ko')
  assert.equal(ends[0].players[0].hp, 0)
  const timed = setup(60000)
  timed.step(62600, 0, 'r')
  timed.step(63100)
  assert.equal(timed.impacts().length, 0)
  assert.equal(timed.packets.at(-1).winner, null)
  assert.equal(timed.packets.at(-1).reason, 'time')
})

test('speed scales damage within bounds for each hand, invalid power defaults to medium', () => {
  for (const hand of ['l', 'r']) {
    const results = [-2, 0, .5, 1, 50, '10', NaN].map(power => {
      const { step, packets, impacts } = setup()
      step(3000, 0, hand, power)
      step(3500)
      assert.equal(impacts()[0].power, packets[0].power)
      return impacts()[0].damage
    })
    const [min, mid, max] = hand === 'l' ? [5, 9, 13] : [8, 14, 20]
    assert.deepEqual(results, [min, min, mid, max, max, mid, mid])
  }
})

test('even a power shot is absorbed by raised fists until the guard runs out', () => {
  const { step, impacts } = setup()
  for (let i = 0; i < 4; i++) {
    const time = 3000 + i * 650
    step(time, 0, 'r', 1)
    step(time + 250, 1, { guard: 1 })
    step(time + 500)
  }
  assert.deepEqual(impacts().map(i => i.damage), [0, 0, 0, 20])
  step(5500, 1, { guard: 0 })
  assert.ok(step(6400).players[1].stamina > 12)
})

test('a dodge opens a single counter with bonus damage, and it can still be blocked', () => {
  for (const mode of ['counter', 'block', 'late']) {
    const { step, impacts } = setup()
    step(3000, 0, 'r')
    step(3400, 1, { x: 1 })
    const slipped = step(3490).players[1]
    assert.equal(slipped.counterMs, 1400)
    const now = mode === 'late' ? 4900 : 3800
    assert.equal(step(now, 1, 'l').players[1].counterMs, 0)
    if (mode === 'block') step(now + 240, 0, { guard: 1 })
    const score = step(now + 410)
    assert.equal(impacts()[1].damage, { counter: 13, late: 9, block: 0 }[mode])
    assert.equal(score.players[1].counters, Number(mode === 'counter'))
    step(now + 600, 1, 'l')
    step(now + 1010)
    assert.equal(impacts()[2].counter, false)
  }
})
