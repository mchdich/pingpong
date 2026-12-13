import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, PerspectiveCamera, Vector3, Quaternion } from '../web/game/three.js'
import { Fighter, opponentPose, firstPerson, viewPose } from '../web/game/kinematics.js'

const capture = [0,0,.16, .04,.43,-.12, -.34,.07,.05,-.57,.9, .39,.35,.08,.56,1.19]
const joint = () => new Group()
const pair = () => [joint(),joint()]
const glove = () => ({root:joint(),fore:joint(),upper:joint(),cap:joint(),halo:{material:{color:{copy(){}}}}})
const body = () => ({
  root:joint(), head:joint(), torso:joint(), neck:joint(), hips:joint(), upper:pair(), fore:pair(),
  legs:pair(), gloves:[glove(),glove()]
})
const tracked = (rig=capture) => {
  const f = new Fighter()
  f.target={rig}
  f.advance(0,16,true)
  return f
}

test('camera poses cross the center line and retain physical depth under attack and guard effects',()=>{
  const f=tracked([0,0,.13, 0,.43,-.12, .39,.07,.88,-.2,.9, -.39,.35,.04,.4,.93])
  const b=body()
  opponentPose(b,f,0,true)
  const left=b.gloves[0].root, right=b.gloves[1].root
  assert.ok(left.position.x>0 && right.position.x<0)
  assert.ok(left.position.z>right.position.z+.4)
  const pose=left.position.clone()
  f.strike('l',300,1,'hook',10)
  f.target.guard=1
  for (const t of [30,100,170,301,360,620]) {
    f.advance(t,20,true)
    opponentPose(b,f,t*.001,true)
    assert.ok(left.position.distanceTo(pose)<.00001)
  }
  opponentPose(b,f,1,false)
  assert.ok(right.position.x<0 && Math.abs(right.position.z-pose.z)<.00001)
})

test('one extended arm moves continuously between input samples without taking over the other',()=>{
  const f=tracked(), arms=[glove(),glove()]
  firstPerson(arms,f,0)
  const before=arms.map(a=>a.root.position.clone())
  const rig=capture.slice()
  rig[8]=1
  rig[6]=.23
  f.target={rig}
  f.advance(16,16,true)
  firstPerson(arms,f,.016)
  const mid=arms[0].root.position.clone()
  f.advance(350,334,true)
  firstPerson(arms,f,.35)
  assert.ok(before[0].z>mid.z && mid.z>arms[0].root.position.z)
  assert.ok(before[1].distanceTo(arms[1].root.position)<1e-6)
  assert.ok(arms[0].root.position.x>0)
})

test('tracked lean moves the point of view and the articulated neck stays attached',()=>{
  const b=body(), f=tracked(), camera=new PerspectiveCamera()
  const q=new Quaternion()
  for(const lean of [-.6,.2,.7]){
    f.target={rig:[lean,.31,-.45,...capture.slice(3)]}
    f.advance(250,250,true)
    viewPose(camera,f,0,1.6,0)
    assert.ok(Math.abs(camera.position.x-lean*.47)<.001)
    assert.ok(camera.position.y<1.6)
    assert.ok(camera.quaternion.angleTo(q)>.1)
    opponentPose(b,f,0,true)
    b.neck.updateMatrix()
    const tip = new Vector3(0,.2,0).applyMatrix4(b.neck.matrix)
    assert.ok(tip.distanceTo(b.head.position)<.06)
  }
})

test('keyboard input generates a punch trajectory and a knockout triggers the fall',()=>{
  const f=new Fighter(), b=body()
  f.strike('r',490,.5,'straight',0)
  f.advance(490,16,false)
  opponentPose(b,f,.49)
  assert.ok(b.gloves[0].root.position.z>.8)
  f.advance(800,16,false)
  opponentPose(b,f,.8)
  assert.ok(b.gloves[0].root.position.z<.5)
  f.target={hp:0}
  f.advance(868,16,false)
  f.advance(1750,16,false)
  assert.equal(f.ko,1)
})

test('a blocked punch comes back early and does not interrupt the other arm',()=>{
  const f=new Fighter(), arms=[glove(),glove()]
  f.strike('l',285,.7,'straight',0)
  f.contact('l',170,true,170)
  f.strike('r',355,.8,'hook',215)
  f.advance(225,16,true)
  firstPerson(arms,f,.225)
  const stopped=arms[0].root.position.z
  assert.ok(stopped>-.16)
  f.advance(420,16,true)
  firstPerson(arms,f,.42)
  assert.ok(arms[0].root.position.z>stopped+.13)
  assert.ok(arms[1].root.position.z<-.04)
})

test('a hit moves the helmet first, then the chest, then settles back into stance',()=>{
  const f=new Fighter(), b=body()
  f.hit={start:0,body:false,force:1,side:.92,lift:.45}
  f.advance(56,16,false)
  opponentPose(b,f,0)
  const first=b.torso.position.z
  assert.ok(b.head.rotation.y>.4 && b.head.position.z<0)
  f.advance(120,64,false)
  opponentPose(b,f,0)
  assert.ok(b.torso.position.z<first-.035)
  f.advance(510,390,false)
  opponentPose(b,f,0)
  assert.ok(Math.abs(b.head.rotation.y)<.03)
  assert.equal(f.impact,0)
})
