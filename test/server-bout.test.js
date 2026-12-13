import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Bout } from '../server/bout.js'
import { glove, sweep, duration } from '../web/game/physics.js'

const pose = { x: 0, y: 0, guard: 0, lx: .25, rx: .75, ly: .45, ry: .45 }

function camera(l = [-.43,.32,.12], r = [.43,.32,.12], options = {}) {
  return { rig: [0,0,0, 0,.45,0, ...l,-.54,1, ...r,.54,1], ...options }
}

function setup(duration = 60000) {
  const packets = []
  const bout = new Bout(0, event => packets.push(event), { countdown: 3000, duration })
  function step(now, by, handOrPose, power, kind) {
    bout.tick(now)
    if (typeof handOrPose === 'string') bout.punch(by, handOrPose, now, power, kind)
    else if (handOrPose) bout.pose(by, { ...pose, ...handOrPose }, now, !!handOrPose.rig)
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
  step(3199, 0, 'l')
  assert.equal(step(3210).players[1].hp, 100)
  assert.equal(step(3260).players[1].hp, 86)
  step(3350, 0, 'r')
  assert.equal(packets.length, 2)
  for (let i = 1; i <= 5; i++) step(3000 + i * 400, 0, 'r')
  assert.equal(impacts().length, 5)
  assert.equal(step(5000).players[0].stamina, 0)
  assert.equal(step(10100).players[0].stamina, 100)
})

test('alternate hands can follow up while the first arm is still on its path', () => {
  const { step, impacts } = setup()
  step(3000, 0, 'l')
  step(3200, 0, 'r')
  step(3370, 0, 'l') // Too soon for either glove.
  step(3400, 0, 'l')
  step(3700)
  assert.deepEqual(impacts().map(i => i.hand), ['l', 'r', 'l'])
})

test('centered punches never snap to an opponent who ducks or leans', () => {
  for (const offset of [{ x: -1 }, { x: 1 }, { y: 1 }]) {
    const { step, impacts } = setup()
    step(3000, 0, 'l')
    step(3120, 1, offset)
    assert.equal(step(3285).players[1].dodges, 1)
    step(3420, 0, 'r')
    step(3580, 1, offset)
    step(3750)
    assert.deepEqual(impacts().map(e => e.result), ['dodge', 'dodge'])
  }
})

test('guard absorbs damage, costs stamina, and expires if pose stops', () => {
  const { step, impacts } = setup()
  step(3000, 0, 'l')
  step(3080, 1, { guard: 1 })
  const block = step(3200).players[1]
  assert.equal(block.blocks, 1)
  assert.equal(block.hp, 100)
  assert.equal(block.stamina, 81)
  step(3700, 0, 'r')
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
  timed.step(62900, 0, 'r')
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
    step(time + 80, 1, { guard: 1 })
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
    step(3100, 1, { x: 1 })
    const slipped = step(3325).players[1]
    assert.equal(slipped.counterMs, 1400)
    const now = mode === 'late' ? 4900 : 3800
    assert.equal(step(now, 1, 'l').players[1].counterMs, 0)
    if (mode === 'block') step(now + 80, 0, { guard: 1 })
    const score = step(now + 410)
    assert.equal(impacts()[1].damage, { counter: 13, late: 9, block: 0 }[mode])
    assert.equal(score.players[1].counters, Number(mode === 'counter'))
    step(now + 600, 1, 'l')
    step(now + 1010)
    assert.equal(impacts()[2].counter, false)
  }
})

test('keyboard attacks share the real arc, hit location and impact direction', () => {
  for (const kind of ['straight', 'hook', 'uppercut', 'body']) {
    const { step, packets, impacts } = setup()
    step(3000, 0, 'r', .5, kind)
    const shot = packets[0]
    assert.equal(shot.delay, duration('r', kind))
    step(3400)
    const hit = impacts()[0]
    assert.equal(hit.kind, kind)
    assert.equal(hit.zone, kind === 'body' ? 'body' : 'head')
    assert.equal(hit.damage, kind === 'body' ? 11 : 14)
    assert.ok(Math.abs(Math.hypot(...hit.direction) - 1) < .001)
    let expected
    for (let t = 0; t < shot.delay && !expected; t += 10) {
      expected = sweep(glove(pose, 'r', shot, t), glove(pose, 'r', shot, t+10), pose)
    }
    assert.deepEqual(hit.point, expected.point)
  }
})

test('a camera strike contacts on the reaching sample, then stays spent until withdrawal', () => {
  const { step, packets, impacts } = setup()
  const held = camera([0, .06, .98])
  step(3000, 0, camera())
  step(3005, 0, 'l', 1)
  step(3040, 0, camera([-.1, .08, .54]))
  assert.equal(impacts().length, 0)
  assert.equal(step(3070, 0, held).players[1].hp, 87)
  step(3190, 0, held)
  step(3400, 0, held)
  step(3401, 0, 'l', 1)
  assert.equal(packets.length, 2)
  step(3450, 0, camera())
  step(3500, 0, 'l', 1)
  step(3550, 0, held)
  assert.equal(impacts().length, 2)
})

test('the final 90 ms before detection count, older trajectories and a stationary hand do not', () => {
  for (const lag of [40, 150]) {
    const { step, impacts } = setup()
    const from = camera(), to = camera([-.04, .06, .97])
    step(3000, 0, from)
    step(3030, 0, to)
    step(3030+lag, 0, 'l')
    if (lag === 40) {
      const expected = sweep(glove(from, 'l'), glove(to, 'l'), pose)
      assert.deepEqual(impacts()[0].point, expected.point)
      assert.deepEqual(impacts()[0].direction, expected.direction)
    } else {
      step(3240, 0, to)
      step(3550)
      assert.equal(impacts()[0].result, 'miss')
    }
  }
})

test('a fast lateral hook crosses the head between non-overlapping samples', () => {
  const { step, impacts } = setup()
  const wide = camera([-.99, .05, .96])
  const across = camera([.99, .05, .96])
  for (const p of [wide, across]) assert.equal(sweep(glove(p, 'l'), glove(p, 'l'), pose), null)
  step(3000, 0, wide)
  step(3000, 0, 'l', .95, 'hook')
  step(3050, 0, across)
  const hit = impacts()[0]
  assert.equal(hit.zone, 'head')
  assert.ok(hit.direction[0] > .99)
  assert.ok(hit.point[0] < 0)
})

test('wide, short and high punches miss outright without granting a counter', () => {
  for (const end of [[-1.22, .04, .99], [0, .04, .49], [0, -1.71, .98]]) {
    const { step, impacts } = setup()
    step(3000, 0, camera())
    step(3010, 0, 'l')
    step(3080, 0, camera(end))
    const score = step(3370).players[1]
    assert.equal(score.hp, 100)
    assert.equal(score.counterMs, 0)
    assert.equal(impacts()[0].result, 'miss')
    assert.ok(impacts()[0].point.every(Number.isFinite))
    step(3390, 0, camera([0, 0, 1]))
    assert.equal(impacts().length, 1)
  }
})

test('cover intercepts a high glove but leaves the torso vulnerable underneath', () => {
  for (const y of [.06, 1.2]) {
    const { step, impacts } = setup()
    step(3000, 1, camera([-.26, .08, .09], [.26, .08, .09], { guard: 1 }))
    step(3000, 0, camera([-.4, y, .05]))
    step(3005, 0, 'l', .5, 'straight')
    const { players } = step(3040, 0, camera([0, y, .97]))
    const hit = impacts()[0]
    assert.equal(hit.zone, y > 1 ? 'body' : 'guard')
    assert.equal(hit.result, y > 1 ? 'hit' : 'block')
    assert.equal(hit.damage, y > 1 ? 7 : 0)
    assert.ok(players[1].stamina < 100)
  }
})

test('camera guard returns immediately with the hands, not on a timer', () => {
  const { step } = setup()
  step(3000, 0, camera())
  step(3005, 0, 'l', .5)
  step(3040, 0, camera([0,.04,.98]))
  const back = camera([-.26,.08,.15], [.26,.08,.15], { guard: 1 })
  assert.equal(step(3120, 0, back).players[0].guard, 1)
})

test('slow cameras recover a crossing inside the lookback but never an older contact', () => {
  for (const lag of [0, 80]) {
    const { step, impacts } = setup()
    step(3000, 0, camera())
    step(3130, 0, camera([0, .05, .95]))
    step(3130+lag, 0, 'l')
    step(3570)
    assert.equal(impacts()[0].result, lag ? 'miss' : 'hit')
  }
})

test('a retracting hand cannot score by cutting through the opponent on the way back', () => {
  const { step, impacts } = setup()
  step(3000, 0, camera([-1.2,0,.96]))
  step(3001, 0, 'l')
  step(3060, 0, camera([0,0,.55]))
  step(3400)
  assert.equal(impacts()[0].result, 'miss')
})

test('an actual tracked slip can be beaten by a glove aimed into that space', () => {
  for (const x of [0, -.92]) {
    const { step, impacts } = setup()
    const opponent = camera()
    opponent.rig[0] = opponent.rig[3] = .76
    step(3000, 1, opponent)
    step(3000, 0, camera())
    step(3005, 0, 'l')
    step(3050, 0, camera([x, .04, .97]))
    step(3380)
    assert.equal(impacts()[0].result, x ? 'hit' : 'dodge')
  }
})

test('a reused landmark buffer preserves both ends of the strike in local practice', () => {
  const { step, impacts } = setup()
  const sample = camera()
  step(3000, 0, sample)
  sample.rig.splice(6, 3, 0, .06, .98)
  step(3040, 0, sample)
  step(3040, 0, 'l')
  assert.equal(impacts()[0].result, 'hit')
})

test('a low keyboard punch travels underneath a high guard', () => {
  const { step, impacts } = setup()
  step(3000, 1, { guard: 1 })
  step(3000, 0, 'r', .5, 'body')
  step(3350)
  assert.equal(impacts()[0].zone, 'body')
  assert.equal(impacts()[0].damage, 11)
})
