import {test} from 'node:test'
import assert from 'node:assert/strict'
import {glove, sweep, cushion, duration, face, reverse} from '../web/game/physics.js'

const guarding = (height, width=.42) => ({
  rig:[0,0,0, 0,.5,0, -width,height,.06,-.64,.83, width,height,.06,.64,.83], guard:1
})

test('a cover at chin or temple height protects the face while leaving a low opening',()=>{
  for(const guard of [guarding(.56,.66), guarding(.18), guarding(-.34)]){
    assert.equal(sweep([0,1.72,.16],[0,1.72,-.43],guard).zone,'guard')
    assert.equal(sweep([0,1.16,.16],[0,1.16,-.43],guard).zone,'body')
  }
})

test('a head moving through the path of a glove counts even if both endpoints would miss',()=>{
  const from=[0,1.72,-.36], to=[0,1.72,-.42]
  const left={x:1},right={x:-1}
  assert.equal(sweep(from,to,left),null)
  assert.equal(sweep(from,to,right),null)
  const strike=sweep(from,to,right,left)
  assert.equal(strike.zone,'head')
  assert.ok(strike.t>0 && strike.t<.5)
  assert.ok(strike.point.every(Number.isFinite))
  assert.deepEqual(reverse(reverse(face(left))),face(left))
})

test('pads limit visible penetration without pulling a missed shot toward the opponent',()=>{
  const shot=[0,1.7,-.43]
  const depth=cushion(shot,{})
  assert.ok(depth<-.22 && depth>-.3)
  assert.ok(cushion(shot,guarding(.11))>-.1)
  assert.ok(cushion(shot,{heave:1,impact:1})<depth-.1)
  assert.equal(cushion(shot,{x:1}),-.43)
  assert.equal(cushion([0,1.7,.17],guarding(.1)),.17)
  assert.deepEqual(shot,[0,1.7,-.43])
})

test('a left hook sweeps into a left-side slip that avoids a straight',()=>{
  const attack=kind=>{
    const s={hand:'l',kind,delay:duration('l',kind)}
    for(let t=0;t<s.delay;t+=5){
      const hit=sweep(glove({},'l',s,t),glove({},'l',s,t+5),{x:1})
      if(hit) return hit
    }
  }
  assert.equal(attack('straight'),undefined)
  assert.equal(attack('hook').zone,'head')
})
