import * as T from './three.js'
import { face, shoulders, corner, glove, phase, cushion } from './physics.js'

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
  impact = 0
  block = 0
  recoil = 0
  heave = 0
  lift = 0
  fold = 0
  reach = 0
  turn = 0
  dip = 0
  shots = {l:null, r:null}

  strike(hand, delay, power, kind, now) {
    this.shots[hand] = { hand, delay, power, kind, start:now, t:0, elapsed:0 }
  }

  contact(hand,now,block,elapsed) {
    const s=this.shots[hand]
    if(!s) return
    s.stop=now
    s.block=block
    s.at=clamp(elapsed??(now-s.start),0,s.delay)
  }

  advance(time,dt,local) {
    const p = this.target
    const next = p.rig || (p.camera ? this.rig || rest : null)
    if (!next) this.rig = null
    else if (!this.rig) this.rig = Float32Array.from(next)
    else {
      const k = 1-exp(-dt/(local ? 13 : 23))
      for (let i=0; i<16; ++i) this.rig[i] += k*(next[i]-this.rig[i])
    }
    const k = 1-exp(-dt/(local ? 29 : 43))
    this.x = mix(this.x,p.x||0,k)
    this.y = mix(this.y,p.y||0,k)
    this.guard = mix(this.guard,p.guard||0,k)
    if (p.hp===0) this.fall ??= time
    this.ko = this.fall == null ? 0 : smooth((time-this.fall-65)/805)
    const h=this.hit
    if (h) {
      // Helmet snaps first, heavier torso follows, then both spring back.
      const age=max(0,time-h.start)
      const t=clamp(age/490)
      const load=smooth(age/53)*(1-smooth((age-62)/289))
      const returnSwing=.14*sin(PI*clamp((age-280)/210))
      const kick=h.force*(load-returnSwing)
      this.impact=h.block?0:h.force*load
      this.block=h.block?kick:0
      this.recoil=h.block?0:kick*h.side
      this.heave=h.force*smooth(age/105)*(1-smooth((age-121)/346))*(h.block?.29:1)
      this.fold=h.body?this.heave:0
      this.lift=h.lift*kick
      if(t===1) this.hit=null
    }
    this.turn=this.reach=this.dip=0
    for(let i=0;i<2;i++){
      const hand=i?'r':'l', s=this.shots[hand]
      const side=i?1:-1
      if(next) {
        const extension=this.rig[i?13:8]
        this.turn+=side*extension
        this.reach=max(this.reach,extension)
      }
      if(!s) continue
      const age=max(0,time-s.start)
      s.t=age/s.delay
      s.elapsed=age
      if(!next) {
        // Rebound from the first point of contact. A covered shot stops
        // short. A clean hit drives the glove a little farther through.
        if(s.stop!=null) {
          const elapsed=max(0,time-s.stop)
          const finish=min(s.delay,s.at+(s.block?2:34))
          s.elapsed=mix(s.at,finish,smooth(elapsed/68))
          s.release=smooth((elapsed-58)/204)
        }
        const {reach,pull}=phase(s,s.elapsed)
        s.reach=reach*(1-(s.release||0))
        s.pull=s.stop==null?pull:0
        this.turn+=side*(s.reach*(s.kind==='hook'?1.26:1)-.52*s.pull)
        this.reach=max(this.reach,s.reach)
        this.dip=max(this.dip,(s.kind==='uppercut'?.09:s.kind==='body'?.065:.025)*s.pull)
      }
      if(age>s.delay+215 || (s.stop!=null && time-s.stop>275)) this.shots[hand]=null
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
  const extended = f.rig && (f.rig[8]>=.68 || f.rig[13]>=.68)
  const block = (f.target.guard>=.62 && !extended) || f.block>.06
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

function orientGlove(g,end,side,reach,local,shot) {
  direction.subVectors(g.position,end).normalize()
  // Align the cuff with the forearm. Turn over for a hook, palm in on a rise.
  direction.lerp(up, (local ? .39 : .32)*(1-reach)).normalize()
  g.quaternion.setFromUnitVectors(up,direction)
  const twist=shot?.kind==='uppercut'?-.92:shot?.kind==='hook'?.84:.33
  g.rotateY(side*(local?-1:1)*(.53*(1-reach)+twist*reach))
  g.rotateZ(side*reach*(local ? -.32 : .33))
}

function knucklePosition(f,hand,s,other) {
  const pos=glove(f,hand,s,s?.elapsed)
  if(s?.release && !f.rig) {
    const rest=glove(f,hand)
    for(let i=0;i<3;i++) pos[i]=mix(pos[i],rest[i],s.release)
    pos[1]-=.044*sin(PI*s.release)
  }
  if(other && (f.rig || s)) pos[2]=cushion(pos,other)
  return pos
}

// In the mirror sign=1. Across the ring the opponent faces the player,
// so the camera's left and right swap, even when the wrists are crossed.
export function opponentPose(model,f,clock,mirror=false,showcase=false,other=null) {
  const {root,head,neck,torso,hips,upper,fore,legs,gloves} = model
  const r=f.rig, sign=mirror?1:-1
  const breathe=sin(clock*3.3), bob=sin(clock*5.2)
  const sway=r?0:.022*sin(clock*2.3)
  const drive=f.reach, recoil=f.recoil, heave=f.heave
  const turn=sign*f.turn
  const [hx,hy]=face(f),[bx,by]=shoulders(f)
  const x=hx*sign+sway+.137*recoil-(r?0:.053*turn)
  const y=hy+(r?0:bob*.012+breathe*.009-f.dip)+.029*f.impact+.087*f.lift-.153*f.fold
  const z=.064+(r?0:.095*drive+.016*breathe)-.153*heave-.08*f.impact+.135*f.fold
  const roll=(r?clamp(-sign*r[2],-.9,.9):sway+f.x*.15)-recoil*.38
  const cx=bx*sign+sway*.77+.072*recoil
  const cy=by+(r?0:bob*.012-f.dip)+.032*f.lift-.074*f.fold
  const cz=.099*drive-.144*heave
  const lean=(r?clamp(-sign*r[5],-.72,.72):-cx*.67)-.172*recoil+.1*turn
  const yaw=((r?0:(showcase?.35:.13)+.074*breathe)-.71*turn+.36*recoil)*(1-f.ko)
  // Roll backward from the feet, release the arms and settle on the mat.
  root.position.set(0,.139*f.ko, -corner-.12*f.ko)
  root.rotation.set(-f.ko*1.569,0,.19*f.ko,'XZY')
  head.position.set(x,y,z)
  head.rotation.set(.073-.39*f.impact-.37*f.lift+.86*f.fold+.015*breathe,
    showcase?-.29+.055*breathe:-.49*x+.73*recoil-.105*turn, roll,'ZXY')
  torso.position.set(cx,cy,cz)
  torso.rotation.set((r?0:.081+f.y*.25+.123*drive)-.18*heave+.55*f.fold,yaw,lean,'ZXY')
  neck.position.set(0,0,-.015).applyQuaternion(torso.quaternion).add(torso.position)
  direction.set(0,-.05,-.015).applyQuaternion(head.quaternion).add(head.position).sub(neck.position)
  neck.scale.y=direction.length()/.20
  neck.quaternion.setFromUnitVectors(up,direction.normalize())
  hips.position.set(0,-.423,0).applyQuaternion(torso.quaternion).add(torso.position)
  hips.rotation.set(0,yaw*.56,lean*.56)
  for (let i=0;i<2;i++) {
    const side=i?1:-1
    const source=sign>0 ? i : 1-i
    const j=source?11:6
    const hand=source?'r':'l'
    const g=gloves[i].root
    const s=f.shots[hand]
    const coil=s?.pull||0
    const guard=f.guard
    shoulder.set(side*.295,.01,0).applyQuaternion(torso.quaternion).add(torso.position)
    const [gx,gy,gz]=knucklePosition(f,hand,s,other)
    const extension=min(r?r[j+2]:s?.reach||0,clamp((.219-gz)/.625))
    const loose=1-extension
    const idle=r?0:loose
    g.position.set(gx*sign+sway*idle,gy+(.019*breathe-.011*side)*idle,corner-gz)
    if(showcase) {
      g.position.x-=side*.047*loose
      g.position.y+=(.095+side*.055)*loose
      g.position.z-=(.123+side*.068)*loose
    }
    g.position.x+=side*(.131*heave+.029*f.block)*loose
    g.position.y-=(.117*heave+.41*f.ko)*loose
    g.position.z-=(.195*heave+.081*f.block)*loose
    if (r) {
      const ex=r[j+3]*sign*.47, ey=1.72-r[j+4]*.47
      const dz=Math.sqrt(max(.002,.33**2-(ex-shoulder.x)**2-(ey-shoulder.y)**2))
      elbow.set(ex,ey,shoulder.z+mix(dz,.31,extension))
    } else {
      const arc=s?.kind==='hook'?sin(PI*extension):0
      elbow.set(mix(shoulder.x+side*(.054+.075*coil),g.position.x*.62+side*.11,extension)+side*.157*arc,
        mix(shoulder.y-.303+.061*guard,g.position.y-.075,extension)+.145*arc,
        mix(shoulder.z+.156,.528,extension))
    }
    if(f.ko) {
      const relax=smooth(f.ko)
      elbow.lerp(direction.set(cx+side*.57,cy-.14,-.026),relax)
      g.position.lerp(direction.set(cx+side*.78,cy-.51,.013),relax)
    }
    orientGlove(g,elbow,side,extension,false,s)
    wrist.set(0,-.18,0).applyQuaternion(g.quaternion).add(g.position)
    bone(upper[i],shoulder,elbow,.33)
    bone(fore[i],elbow,wrist,.29)
    gloveLight(gloves[i],f,s,true)
    shoulder.set(side*.112,-.136,0).applyQuaternion(hips.quaternion).add(hips.position)
    elbow.set(side*(.247+.093*f.ko)+hips.position.x*.22,0,mix(side*.21,-.049,f.ko))
    bone(legs[i],shoulder,elbow,.92)
  }
}

export function viewPose(camera,f,clock,aspect,shake,reduced=false,follow=0) {
  const r=f.rig, [hx,hy]=face(f)
  const lean=r?-r[2]*.49:-f.x*.096
  const movement=reduced?0:1
  const x=hx+(r?0:.011*sin(clock*2.5)-.039*f.turn*movement)
  const y=hy-.035+(r?0:.008*cos(clock*3.4)-f.dip*.61)
  camera.position.set(x+shake*sin(clock*92)+.052*f.recoil*movement,
    y+shake*cos(clock*108)-1.35*f.ko-.05*f.fold*movement,
    .715+.31*f.ko+max(0,1-aspect)*.53+(.106*f.heave-.084*f.reach)*movement)
  // Look slightly back into the ring from a deep slip or duck.
  const duck=clamp((1.63-hy)/.3)
  camera.rotation.set(-.164+.144*duck+f.ko*.95-follow*.55+shake*.68+movement*(.075*f.impact-.34*f.fold),
    hx*.36-.04*f.recoil*movement,lean+f.ko*.61+shake*sin(clock*75)+movement*(.041*f.turn+.102*f.recoil),'YXZ')
}

// All four gloves and both hit volumes now share one world space. Head
// motion moves the lens independently of the hands, including on impact.
export function firstPerson(hands,f,clock,other=null) {
  const r=f.rig, [hx,hy]=face(f)
  for(let i=0;i<2;i++) {
    const side=i?1:-1, j=i?11:6
    const hand=hands[i], g=hand.root
    const name=i?'r':'l', s=f.shots[name]
    const [x,y,z]=knucklePosition(f,name,s,other)
    const reach=min(r?r[j+2]:s?.reach||0,clamp((.219-z)/.625))
    g.position.set(x,y-1.48*f.ko,z+.064*f.block)
    if (r) {
      elbow.set(r[j+3]*.47,1.72-r[j+4]*.47-1.48*f.ko,.475-.35*reach)
    } else {
      const arc=s?.kind==='hook'?sin(PI*reach):0
      g.position.y+=(.013*sin(clock*4+side)-.071*f.impact)*(1-reach)
      elbow.set(mix(hx+side*.346,x*.56+side*.154,reach)+side*.177*arc,
        mix(hy-.49,g.position.y-.101,reach)+.116*arc-1.48*f.ko,
        mix(.572,.091,reach))
    }
    orientGlove(g,elbow,side,reach,true,s)
    wrist.set(0,-.185,0).applyQuaternion(g.quaternion).add(g.position)
    bone(hand.fore,elbow,wrist,.29)
    hand.fore.rotateY(-side*1.36)
    hand.cap.position.copy(elbow)
    shoulder.set(hx+side*.28,hy-.295-1.48*f.ko,.785-.263*reach)
    bone(hand.upper,shoulder,elbow,.33)
    gloveLight(hand,f,s,false)
  }
}
