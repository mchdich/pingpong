import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Solo } from '../web/game/solo.js'

const stance = { x:0, y:0, guard:1, lx:.25, ly:.1, rx:.75, ry:.1 }

test('solo pauses the round and bot together and keeps a held guard through the countdown', () => {
  const events = []
  let now = 0
  const game = new Solo(e => events.push(e), () => now)
  game.pose(stance)
  game.frame()
  assert.equal(events.at(-1).phase,'countdown')
  assert.equal(events.at(-1).ms,3000)
  for (now=40;now<=3000;now+=40) game.frame()
  assert.equal(events.at(-1).phase,'fight')
  assert.equal(events.at(-1).ms,60000)
  game.pause(true)
  now += 90000
  game.frame()
  game.punch('l',1,'straight')
  assert.equal(events.at(-1).ms,60000)
  game.pause(false)
  for (let i=0;i<56;i++,now+=40) game.frame()
  assert.equal(events.find(e=>e.type==='impact').result, 'block')
  assert.equal(events.at(-1).players[0].hp,100)
  assert.equal(events.at(-1).players[0].thrown,0)
  assert.equal(events.at(-1).ms,57760)
})

test('the local round ends once and stops accepting input after a knockout', () => {
  const events = []
  let now = 800
  const game = new Solo(e => events.push(e), () => now)
  for (;now<65000;now+=40) game.frame()
  game.punch('r',1,'hook')
  game.pose(stance)
  game.frame()
  assert.equal(events.at(-1).type,'end')
  assert.equal(events.at(-1).reason,'ko')
  assert.equal(events.at(-1).winner,1)
  assert.equal(events.filter(e=>e.type==='end').length,1)
})
