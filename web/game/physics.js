// Both browsers and the referee use metres in the attacker's coordinate
// system. The camera is behind the red boxer, looking down the -Z axis.
// Change corners by rotating X and Z together through 180 degrees.
const { min, max, sin, PI, sqrt, hypot } = Math
const mix = (a,b,t) => a+(b-a)*t
const clamp = (t,a=0,b=1) => min(b,max(a,t))
const ease = t => { t=clamp(t); return t*t*(3-2*t) }
export const corner = .56
export const knuckles = .111
export const reverse = ([x,y,z]) => [-x,y,-z]

export function face(pose) {
  const r=pose.rig
  return r ? [r[0]*.47,1.72-r[1]*.47,corner-.064]
    : [(pose.x||0)*.34,1.72-(pose.y||0)*.33,corner-.064]
}

export function shoulders(pose) {
  const [x,y]=face(pose)
  const r=pose.rig
  if (!r) return [.78*x,y-.218+.046*(pose.y||0),corner]
  return [x+clamp(.47*r[3]-x,-.095,.095),y+clamp(.47*(r[1]-r[4]),-.28,-.16),corner]
}

export function duration(hand,kind) {
  return kind==='hook' ? 355 : kind==='uppercut' ? 370 : hand==='l' ? 285 : 325
}

export function phase(shot,elapsed) {
  const t=elapsed/shot.delay
  const wind=shot.kind==='straight' ? .25 : .31
  const drive=ease((t-wind)/(1-wind))
  const back=ease((elapsed-shot.delay-11)/186)
  return {pull:ease(t/wind)*(1-ease((t-wind)/.36)), reach:drive*(1-back), back}
}

// Camera reach is independent for each glove. Correct for apparent motion
// away from the optical axis as a hand moves closer to the camera. No
// opponent position is used to compute this path.
export function glove(pose,hand,shot,elapsed=0) {
  const r=pose.rig
  const [hx,hy]=face(pose)
  const side=hand==='l' ? -1 : 1
  if(r) {
    const j=hand==='l' ? 6 : 11
    const e=clamp(r[j+2])
    const span=.465*(1-.205*e)
    const x=hx+(r[j]-r[0])*span
    const y=hy-(r[j+1]-r[1])*span+.026*e
    return [x,y,.185-.625*e]
  }
  const g=pose.guard||0
  const startX=hx+side*mix(.283,.135,g)
  const startY=hy-mix(.238,.075,g)+side*.021
  const startZ=.114+side*.024+g*.058
  if(!shot || shot.hand!==hand) return [startX,startY,startZ]
  const {pull,reach,back}=phase(shot,elapsed)
  const arc=sin(PI*reach)*(1-back)
  const hook=shot.kind==='hook', upper=shot.kind==='uppercut'
  const load=upper ? .137 : hook ? .084 : .028
  const body=shot.kind==='body'
  const endY=body ? 1.335 : upper ? 1.864 : 1.724
  const x=mix(startX,side*(hook?-.087:.022)+hx*.27,reach)
    +side*(pull*(hook ? .114 : .027)+arc*(hook ? .221 : .013))
  const y=mix(startY,endY,reach)-pull*load+arc*(upper ? -.216 : hook ? .102 : body ? -.085 : .045)
  const z=mix(startZ,-.43,reach)+pull*.068+arc*(upper ? .098 : hook ? -.042 : 0)
  return [x,y,z]
}

function targets(pose) {
  const [x,y,z]=reverse(face(pose))
  const [bx,by,bz]=reverse(shoulders(pose))
  const volumes=[
    ['head',[x,y,z],[.136,.158,.152]],
    ['body',[bx,by-.116,bz+.017],[.235,.213,.153]],
    ['body',[bx*.94,by-.302,bz],[.178,.127,.125]]
  ]
  if(pose.guard>=.62) {
    // Each fist intercepts projectiles on its own path. The forearms
    // together protect the space between the hands in a high cover.
    const l=reverse(glove(pose,'l')), r=reverse(glove(pose,'r'))
    volumes.push(['guard',l,[.114,.134,.102]],['guard',r,[.114,.134,.102]])
    // A chin guard also covers the bridge of the nose. Keep the gap
    // below the elbows open for a low strike.
    volumes.push(['guard',[mix(x,(l[0]+r[0])*.5,.6),clamp((l[1]+r[1])*.5,y-.083,y+.055),(l[2]+r[2])*.5],
      [clamp(Math.abs(l[0]-r[0])*.47,.089,.219),.114,.085]])
  }
  return volumes
}

// Find the first intersection of the glove with the moving target. In the
// target's rest frame this is a segment against an expanded unit ellipsoid.
// Sweeping between observations prevents tunnelling on slow webcams.
function contact(from,to,old,center,radii) {
  let aa=0,bb=0,cc=-1
  for(let axis=0;axis<3;axis++){
    const radius=radii[axis]+knuckles
    const p=(from[axis]-old[axis])/radius
    const v=(to[axis]-center[axis])/radius-p
    aa+=v*v
    bb+=p*v
    cc+=p*p
  }
  if(cc<=0) return 0
  if(aa<1e-10 || bb>=0) return Infinity
  const d=bb*bb-aa*cc
  return d<0 ? Infinity : (-bb-sqrt(d))/aa
}

export function sweep(from,to,defender,previous=defender) {
  const now=targets(defender)
  const before=previous===defender ? now : targets(previous)
  let first=Infinity, zone, point
  for(let i=0;i<now.length;i++){
    const [part,center,radii]=now[i]
    const old=before[i]?.[1]||center
    const t=contact(from,to,old,center,radii)
    if(t>1 || t>=first) continue
    first=t
    zone=part
    const ball=from.map((value,j)=>mix(value,to[j],t))
    const normal=ball.map((value,j)=>mix(old[j],center[j],t)-value)
    const length=hypot(...normal)||1
    point=ball.map((v,j)=>v+normal[j]*knuckles/length)
  }
  if(!zone) return null
  const delta=to.map((v,j)=>v-from[j])
  const speed=hypot(...delta)
  return {zone,point,direction:speed>.0001 ? delta.map(v=>v/speed) : [0,0,-1],t:first}
}

// The projection can put a tracked wrist inside the other boxer. Limit
// only the rendered depth at that X/Y to the padded target surface.
// Keep measuring the entire original path for contact and power.
export function cushion([x,y,z], defender) {
  if (!defender || z>.057 || defender.ko>.08) return z
  let depth=z
  for (const [zone,center,radii] of targets(defender)) {
    const [cx,cy,cz]=center
    const [a,b,c]=radii
    const section=1-((x-cx)/(a+knuckles))**2-((y-cy)/(b+knuckles))**2
    if(section<=0) continue
    const give=zone==='guard'?defender.block*.094:zone==='head'?
      defender.heave*.15+defender.impact*.064:defender.heave*.131
    const surface=cz+sqrt(section)*(c+knuckles)-.022-(give||0)
    // Feather glancing contact so a sideways sweep slides off the edge.
    depth=max(depth,mix(z,surface,ease(section/.5)))
  }
  return depth
}
