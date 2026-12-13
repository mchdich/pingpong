import * as T from './three.js'

const { sin, cos, max, min, exp, PI } = Math
export const clamp = (t, lo=0, hi=1) => min(hi,max(lo,t))
const mix = (a,b,t) => a+(b-a)*t
const smooth = v => { const x=clamp(v); return x*x*(3-2*x) }
const still = {x:0,y:0,guard:0}
const down = new T.Vector3(0,-1,0), up = new T.Vector3(0,1,0)
const direction = new T.Vector3(), wrist = new T.Vector3()
const elbow = new T.Vector3(), shoulder = new T.Vector3()
const rest = [0,0,0, 0,.45,0, -.43,.32,0,-.54,1, .43,.32,0,.54,1]

export class Fighter {
  target = still
  x = 0
  y = 0
  ko = 0
  guard = 0
  recoil = 0
  impact = 0
  block = 0
  reach = 0
  pull = 0

  strike(hand, delay, aimX, aimY, power, now) {
    this.shot = { hand, delay, aimX, aimY, power, start:now, t:0 }
  }

  advance(time,dt,local) {
    const p = this.target
    const next = p.rig || (p.camera ? this.rig || rest : null)
    // The same joint stream powers the mirror, the first-person hands and
    // the other player's avatar. Keep the interpolation independent of FPS.
    if (!next) this.rig = null
    else if (!this.rig) this.rig = Float32Array.from(next)
    else {
      const k = 1-exp(-dt/(local ? 18 : 32))
      for (let i=0; i<16; ++i) this.rig[i] += k*(next[i]-this.rig[i])
    }
    const k = 1-exp(-dt/(local ? 35 : 52))
    this.x = mix(this.x,p.x||0,k)
    this.y = mix(this.y,p.y||0,k)
    this.guard = mix(this.guard,p.guard||0,k)
    if (p.hp===0) this.fall ??= time
    this.ko = this.fall == null ? 0 : smooth((time-this.fall-80)/670)
    const hit = this.hit
    if (hit) {
      const t=clamp((time-hit.start)/390)
      const a=hit.force * (1-t)**2
      this.recoil = hit.block ? 0 : a * hit.side
      this.impact = hit.block ? 0 : a
      this.block = hit.block ? a : 0
      if(t===1) this.hit=null
    }
    const s = this.shot
    this.reach = this.pull = 0
    if (s) {
      const age = max(0,time-s.start)
      s.t = age/s.delay
      // A synthetic wind-up and arc are only used for keyboard controls.
      if (!next) {
        const load = local ? .22 : .44
        this.pull = smooth(s.t/load*1.4)*(1-smooth((s.t-load)/.36))
        this.reach = smooth((s.t-load)/(1-load))*(1-smooth((age-s.delay-20)/180))
      }
      if (age>s.delay+210) this.shot=null
    }
  }
}

// Rigid armor rotates around the measured pivot. Longitudinal scaling
// accommodates the different proportions of each player's limbs.
function bone(node,a,b,length) {
  node.position.copy(a)
  direction.subVectors(b,a)
  const size = direction.length()
  if(size>.0001) node.quaternion.setFromUnitVectors(down,direction.multiplyScalar(1/size))
  node.scale.y = max(.24,size/length)
}

const cyan = new T.Color(0x15faff), hot = new T.Color(0xff5b12)
const ember = new T.Color(0xfc1428), warm = new T.Color(0xffc343), cool = new T.Color(0x198eff)
function gloveLight(glove,f,shot,enemy) {
  const pulse = shot && shot.t < .89 && enemy
  const power = shot && shot.power>=.75 && shot.t<1.12
  const block = f.target.guard>=.62 || f.block>.06
  const shade = block ? cyan : power ? warm : pulse ? hot : enemy ? cool : ember
  const intensity = block ? 3 + 5*f.block : pulse ? 4+2*sin(shot.t*17) : power ? 3 : .65
  const m = glove.light
  if (m?.emissive) {
    m.emissive.copy(shade)
    m.emissiveIntensity = intensity
  }
  const halo = glove.halo
  halo.visible = !!(block || pulse || power)
  if (glove.rim) glove.rim.copy(shade).multiplyScalar(halo.visible ? intensity*1.65 : 0)
  if (halo.visible) {
    halo.material.color.copy(shade)
    halo.material.opacity = block ? .24+f.block*.42 : pulse ? .48 : .31
  }
}

function orientGlove(g,end,side,reach,local) {
  direction.subVectors(g.position,end).normalize()
  // A bent wrist keeps the knuckles high while the forearm turns over.
  direction.lerp(up, (local ? .41 : .32)*(1-reach)).normalize()
  g.quaternion.setFromUnitVectors(up,direction)
  g.rotateY(side*(local ? -.62 : .39)*(1-reach*.58))
  g.rotateZ(side*reach*(local ? -.45 : .38))
}

// In the mirror sign=1. Across the ring the opponent faces the player,
// so the camera's left and right swap, even when the wrists are crossed.
export function opponentPose(model,f,clock,mirror=false,showcase=false) {
  const {root,head,neck,torso,hips,upper,fore,legs,gloves} = model
  const r=f.rig, s=f.shot, sign=mirror?1:-1
  const turn = s ? (s.hand==='l' ? -sign : sign) : 0
  const breathe = sin(clock*3.3), bob = sin(clock*5.2)
  const sway = .025*sin(clock*2.3)
  const drive = f.reach, recoil=f.recoil
  const x = r ? r[0]*sign*.47 : sway-f.x*.31+turn*(.05*f.pull-.052*drive)+recoil*.072
  const y = r ? 1.72-r[1]*.47 : 1.72+bob*.012+breathe*.009-f.y*.29+.026*f.impact
  const z = .064 + (r ? 0 : .108*drive-.07*f.impact+.016*breathe)
  const roll = r ? clamp(-sign*r[2],-.9,.9) : sway - recoil*.24 + f.x*.11
  const cx = r ? x+clamp(r[3]*sign*.47-x,-.095,.095) : x*.78
  const cy = r ? y+clamp((r[1]-r[4])*.47,-.28,-.16) : y-.218+f.y*.046
  const cz = r ? 0 : .085*drive-.05*f.impact
  const lean = r ? clamp(-sign*r[5],-.72,.72) : -cx*.55 - .07*recoil
  const yaw = r ? clamp((r[8]-r[13])*sign*.51,-.52,.52) :
    (showcase ? .35 : .175)+.085*breathe+turn*(f.pull*.18-drive*.73)
  root.position.set(0,-.84*f.ko, -.65-.64*f.ko)
  root.rotation.set(-f.ko*.76,0,.37*f.ko)
  head.position.set(x,y,z)
  head.rotation.set(.035-.19*f.impact+.014*breathe, showcase ? -.29+.055*breathe : -.36*x, roll,'ZXY')
  torso.position.set(cx,cy,cz)
  torso.rotation.set((r ? 0 : .04+f.y*.22+.09*drive)-.08*f.impact,yaw,lean,'ZXY')
  neck.position.set(0,0,-.015).applyQuaternion(torso.quaternion).add(torso.position)
  direction.set(0,-.05,-.015).applyQuaternion(head.quaternion).add(head.position).sub(neck.position)
  neck.scale.y = direction.length()/.20
  neck.quaternion.setFromUnitVectors(up,direction.normalize())
  hips.position.set(0,-.423,0).applyQuaternion(torso.quaternion).add(torso.position)
  hips.rotation.set(0,yaw*.56,lean*.56)
  for (let i=0;i<2;i++) {
    const side=i?1:-1
    const source=sign>0 ? i : 1-i
    const j=source?11:6
    const g=gloves[i].root
    const strike = side===turn ? s : null
    const extension = r ? r[j+2] : strike ? drive : 0
    const coil = strike ? f.pull : 0
    const guard = f.guard
    shoulder.set(side*.295,.01,0).applyQuaternion(torso.quaternion).add(torso.position)
    if (r) {
      // The detector supplies positions projected on a single image. Back
      // project the hand along its camera ray as it approaches the lens.
      const foreshorten = 1-extension*.54
      g.position.set(x + ((sign*r[j]-sign*r[0])*.47)*foreshorten,
        y-(r[j+1]-r[1])*.47*foreshorten, .293+.585*extension)
      const ex = r[j+3]*sign*.47, ey = 1.72-r[j+4]*.47
      const dz = Math.sqrt(max(.002,.33**2-(ex-shoulder.x)**2-(ey-shoulder.y)**2))
      elbow.set(ex,ey,shoulder.z+mix(dz,.31,extension))
    } else {
      const stance = showcase ? .236 : .248
      const hx = cx + side*(mix(stance,.131,guard)+.042*coil+.035*f.block)
      const hy = y - mix(showcase ? .139 : .186,.052,guard)+side*(showcase ? .026 : -.028)+.018*breathe-.04*f.impact
      const hz = .32-(showcase ? .084 : .04)*side-.075*coil+.018*bob-.026*guard
      g.position.set(mix(hx,(strike?.aimX||0)*.315+side*.026,extension),
        mix(hy+.06*coil,1.68-(strike?.aimY||0)*.285,extension)+sin(extension*PI)*.05,
        mix(hz,.9,extension))
      elbow.set(mix(shoulder.x+side*(.054+.055*coil),g.position.x*.68+side*.08,extension),
        mix(shoulder.y-.302+.059*guard,g.position.y-.055,extension),
        mix(shoulder.z+.136,.529,extension))
    }
    orientGlove(g,elbow,side,extension,false)
    wrist.set(0,-.18,0).applyQuaternion(g.quaternion).add(g.position)
    bone(upper[i],shoulder,elbow,.33)
    bone(fore[i],elbow,wrist,.29)
    gloveLight(gloves[i],f,strike,true)
    shoulder.set(side*.112,-.136,0).applyQuaternion(hips.quaternion).add(hips.position)
    elbow.set(side*.247+hips.position.x*.22,0,side*.21)
    bone(legs[i],shoulder,elbow,.92)
  }
}

export function viewPose(camera,f,clock,aspect,shake) {
  const r=f.rig
  const x = r ? r[0]*.47 : f.x*.315+.011*sin(clock*2.5)
  const y = r ? 1.68-r[1]*.47 : 1.68-f.y*.285+.008*cos(clock*3.4)
  const lean = r ? -r[2]*.49 : -f.x*.062
  camera.position.set(x+shake*sin(clock*92),y+shake*cos(clock*108)-.74*f.ko,
    .63+.32*f.ko+(aspect<1 ? (1-aspect)*.5 : 0))
  camera.rotation.set(-.15+f.ko*.95+shake*.52,-f.recoil*.023,lean+f.ko*.61+shake*sin(clock*75),'YXZ')
}

// The near hands and elbows are expressed relative to the player's head.
// Keep each sample live through power hits, guarding and punch recovery.
export function firstPerson(hands,f,clock,aspect) {
  const r=f.rig, s=f.shot
  const span=clamp(aspect*.68,.48,1)
  for(let i=0;i<2;i++) {
    const side=i?1:-1, j=i?11:6
    const hand=hands[i], g=hand.root
    const strike=s && s.hand===(i?'r':'l') ? s : null
    const reach = r ? r[j+2] : strike ? f.reach : 0
    if (r) {
      const d=.48+.44*reach
      g.position.set((r[j]-r[0])*.47*span,-.022-(r[j+1]-r[1])*.4-f.ko*.48,-d)
      elbow.set((r[j+3]-r[0])*.52*span,-.015-(r[j+4]-r[1])*.45-f.ko*.48,-.172-.3*reach)
    } else {
      const guard=f.guard
      const wind = strike ? f.pull : 0
      const shift = (strike?.aimX||0)*-.31-f.x*.315
      const dx = side*(mix(.307,.132,guard)+.031*wind+.018*f.block)*span
      const dy = mix(-.161,-.049,guard)-.025*wind+.01*side+.012*sin(clock*4+side)-.054*f.impact
      g.position.set(mix(dx,shift+side*.022,reach),mix(dy,.166+((strike?.aimY||0)-f.y)*-.28,reach)-f.ko*.48,
        -.45+.049*wind-.5*reach)
      elbow.set(mix(side*.346*span,shift*.57+side*.175,reach),mix(-.425,-.137,reach)-f.ko*.48,-.108-.396*reach)
    }
    orientGlove(g,elbow,side,reach,true)
    wrist.set(0,-.185,0).applyQuaternion(g.quaternion).add(g.position)
    bone(hand.fore,elbow,wrist,.29)
    hand.fore.rotateY(-side*1.36)
    hand.cap.position.copy(elbow)
    shoulder.set(side*.28,-.5,.24)
    bone(hand.upper,shoulder,elbow,.33)
    gloveLight(hand,f,strike,false)
  }
}
