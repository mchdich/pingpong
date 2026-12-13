import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FrameBudget, CameraPacer } from '../web/pacing.js'

test('slow draws shed extras quickly but require sustained smoothness to restore them', () => {
  const budget = new FrameBudget({ hardwareConcurrency: 8 })
  let time = 1
  function frames(count, hz) {
    while (count--) budget.sample(time += 1000 / hz)
  }
  frames(90, 60)
  time += 3000
  frames(1, 60)
  assert.equal(budget.lite, false)
  frames(35, 30)
  assert.equal(budget.lite, true)
  frames(260, 60)
  assert.equal(budget.lite, true)
  frames(200, 60)
  assert.equal(budget.lite, false)
  assert.ok(new FrameBudget({ hardwareConcurrency: 2 }).lite)
  assert.ok(new FrameBudget({ deviceMemory: 4 }).lite)
})

test('sampling preserves input frequency and skips stale frames after delays', () => {
  for (const [lite, idle, expected] of [[false,false,30], [true,false,24], [true,true,10]]) {
    const pacer = new CameraPacer()
    let count = 0
    for (let i = 0; i < 300; i++) {
      if (pacer.due(i * 1000 / 30, false, lite, idle)) count++
    }
    assert.ok(Math.abs(count - expected * 10) <= 1, String(count))
    assert.ok(pacer.due(25000, false, lite, idle))
    assert.ok(!pacer.due(25004, false, lite, idle))
  }
})

test('slow inference leaves drawing time, and recovers its cadence when the load falls', () => {
  const pacer = new CameraPacer()
  for (let i = 0; i < 45; i++) pacer.record(70)
  pacer.due(0, true, false, false)
  assert.equal(pacer.next, 100)
  pacer.due(100, false, false, false)
  assert.ok(Math.abs(pacer.next - 100 - 1000 / 15) < 1)
  for (let i = 0; i < 45; i++) pacer.record(12)
  pacer.due(1000, false, false, false)
  assert.ok(pacer.next < 1034)
})

test('under sustained load even a low-end laptop can progressively shed pixels and recover', () => {
  const budget = new FrameBudget({ hardwareConcurrency: 2 })
  let time = 1
  function frames(seconds, hz) {
    for (let i = 0; i < seconds * hz; i++) budget.sample(time += 1000 / hz)
  }
  assert.equal(budget.density, 2)
  frames(1.2, 35)
  assert.equal(budget.density, 1.5)
  frames(4, 35)
  assert.equal(budget.density, 1.25)
  frames(7, 60)
  assert.equal(budget.density, 1.5)
  frames(15, 60)
  assert.equal(budget.density, 2)
  assert.equal(budget.lite, true)
})

test('a display locked at 30 Hz keeps detail, but missed frames still drop resolution', () => {
  const budget = new FrameBudget({ hardwareConcurrency: 8 })
  let time = 1
  for(let i=0;i<200;i++) budget.sample(time+=1000/30)
  assert.equal(budget.density, 2)
  for(let i=0;i<60;i++) budget.sample(time+=i%5===0?67:33)
  assert.equal(budget.density, 1.25)
})
