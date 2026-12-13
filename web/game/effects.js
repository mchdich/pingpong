import * as T from './three.js'

const { min, max, sin, cos, random, PI } = Math
const sat = v => min(1, max(0, v))
const up = new T.Vector3(0,1,0), right = new T.Vector3(1,0,0)
const color = hex => new T.Color(hex)
const red = color(0xff1829), rose = color(0xff896c)
const blue = color(0x1968ff), sky = color(0x75eaff)
const cyan = color(0x14dfff), gold = color(0xff7113)
const frosted = color(0xccffff), whiteHot = color(0xffd27b)
const water = color(0xc3e4ff)

// Draw all speed ribbons, waves and sparks as one additive mesh. Every
// vertex has its own alpha so the edges and tails can fall away to zero.
class Batch {
  constructor(scene) {
    const g = new T.BufferGeometry()
    const attribute = (size,n) => new T.BufferAttribute(new Float32Array(size*n),n).setUsage(T.DynamicDrawUsage)
    this.pos = attribute(4096,3)
    this.tint = attribute(4096,4)
    this.idx = new T.BufferAttribute(new Uint16Array(4096*6),1).setUsage(T.DynamicDrawUsage)
    g.setAttribute('position',this.pos)
    g.setAttribute('color',this.tint)
    g.setIndex(this.idx)
    const mat = new T.MeshBasicMaterial({
      vertexColors:true, transparent:true, blending:T.AdditiveBlending, fog:false,
      depthWrite:false, toneMapped:false, side:T.DoubleSide, forceSinglePass:true
    })
    this.mesh = new T.Mesh(g,mat)
    this.mesh.frustumCulled = this.mesh.visible = false
    this.mesh.renderOrder = 5
    scene.add(this.mesh)
  }

  vertex(p,axis,offset,c,alpha) {
    const i = this.n++
    this.pos.setXYZ(i,p.x+axis.x*offset,p.y+axis.y*offset,p.z+axis.z*offset)
    this.tint.setXYZW(i,c.r,c.g,c.b,alpha)
  }

  // Connect a new cross-section to the preceding one.
  join(width) {
    const indices = this.idx.array
    for(let j=this.n-width; j<this.n-1; j++) {
      indices[this.count++]=j-width
      indices[this.count++]=j-width+1
      indices[this.count++]=j
      indices[this.count++]=j
      indices[this.count++]=j-width+1
      indices[this.count++]=j+1
    }
  }

  finish() {
    this.mesh.visible = this.count>0
    if (!this.count) return
    this.mesh.geometry.setDrawRange(0,this.count)
    for(const attr of [this.pos,this.tint,this.idx]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,attr===this.idx ? this.count : this.n*attr.itemSize)
      attr.needsUpdate = true
    }
  }
}

// Stable transverse axes around a punch, including near-vertical uppercuts.
function basis(normal,x,y) {
  x.crossVectors(Math.abs(normal.y)>.96 ? right : up,normal).normalize()
  y.crossVectors(normal,x)
}

const samples = 32
const normal = new T.Vector3(), xAxis = new T.Vector3(), yAxis = new T.Vector3()
const radial = new T.Vector3(), center = new T.Vector3(), tangent = new T.Vector3()
class Wake {
  constructor(index) {
    this.side = index%2 ? 1 : -1
    this.local = index<2
    this.points = Array.from({length:samples},()=>new T.Vector3())
    this.times = new Float64Array(samples)
    this.reset()
  }

  reset() {
    this.head = this.length = 0
    this.end = -Infinity
    this.span = 0
  }

  track(p,now,power,active) {
    // Retain a little pre-roll. Camera punches may already be halfway to
    // full extension when the first attack packet reaches the other player.
    const prior = (this.head+samples-1)%samples
    const dt = now-this.times[prior]
    if (this.length && (dt>160 || dt<0)) this.reset()
    if (this.length && dt<4) this.points[prior].copy(p)
    else {
      this.times[this.head] = now
      this.points[this.head].copy(p)
      this.head = (this.head+1)%samples
      this.length = min(samples,this.length+1)
    }
    if (!active || this.length<2) return
    const last = (this.head+samples-1)%samples
    const before = (last+samples-1)%samples
    const delta = normal.subVectors(p,this.points[before])
    const speed = delta.length()*1000/max(4,now-this.times[before])
    // Once the glove starts coming back, leave the wake in its original
    // position and let it disappear. A short lateral hook still registers.
    if (speed<.48 || (this.local?delta.z:-delta.z)>.33*delta.length()) return
    this.end = this.times[last]
    this.tip = last
    this.span = this.length
    this.power = sat(power)
  }

  // Cubic interpolation preserves the measured points but also rounds
  // their corners when there are only two or three samples per swing.
  sample(a,b,stop,target) {
    const t=this.times, p=this.points
    const prev=a===this.tip ? a : (a+1)%samples
    const next=b===stop ? b : (b+samples-1)%samples
    const dt=t[a]-t[b]
    const u=sat((t[a]-target)/dt), v=1-u
    center.lerpVectors(p[a],p[b],u*u*(3-2*u))
    center.addScaledVector(tangent.subVectors(p[b],p[prev]),u*v*v*dt/(t[prev]-t[b]))
    center.addScaledVector(tangent.subVectors(p[next],p[a]),-u*u*v*dt/(t[a]-t[next]))
  }

  draw(batch,now,lite) {
    const age = max(0,now-this.end)
    const life = 106+this.power*54
    if (age>=life || this.span<2 || this.times[this.tip]!==this.end) return
    const previous = this.points
    const tip = this.tip
    const p = previous[tip]
    let stop=tip
    for(let i=1;i<this.span;i++) {
      const j=(tip+samples-i)%samples
      if (this.times[j]>=this.end) break
      stop=j
      if (this.end-this.times[j]>=life) break
    }
    const duration=min(life,this.end-this.times[stop])
    if (duration<4) return
    normal.subVectors(p,previous[stop])
    const speed=normal.length()*1000/(this.end-this.times[stop])
    const alpha=sat((speed-.36)/2.15)*sat(duration/58)*(1-age/life)**2
    if (alpha<.02) return
    normal.normalize()
    basis(normal,xAxis,yAxis)
    if (this.local) xAxis.negate()
    xAxis.multiplyScalar(this.side)
    const shade=this.local?red:blue, hot=this.local?rose:sky
    const steps=lite?12:20
    const strips=lite||this.power<.42 ? 2 : 3
    for(let strip=0;strip<strips;strip++) {
      let a=tip, b=(a+samples-1)%samples
      const gain=alpha*(strip===0 ? 1 : strip===1 ? .8 : .55)*(.7+.3*this.power)
      const start=strip===0 ? .21 : strip===1 ? (this.local?1.6:1.14) : -.49
      const curl=(strip===0 ? .46 : strip===1 ? .64 : .27)*(this.local?1:-1)
      for(let k=0;k<=steps;k++) {
        const t=k/steps, target=this.end-t*duration*(1-strip*.14)
        while(this.times[b]>target && b!==stop) {
          a=b
          b=(b+samples-1)%samples
        }
        this.sample(a,b,stop,target)
        const angle=start+curl*t*t
        radial.copy(xAxis).multiplyScalar(cos(angle)).addScaledVector(yAxis,sin(angle))
        const spread=1-(1-min(1,t*3.5))**2
        const r=.079+spread*(this.local?.035:.074)+t*(this.local?.045:.093)
        const width=(1-t)*(strip===0 ? 1 : .64)*(this.local ? 1 : 1.45)
        const intensity=gain*(1-t*t)*min(1,t*8+.22)
        batch.vertex(center,radial,r-.052*width,shade,0)
        batch.vertex(center,radial,r-.008*width,shade,.42*intensity)
        batch.vertex(center,radial,r,hot,.87*intensity)
        batch.vertex(center,radial,r+.004*width,shade,.36*intensity)
        batch.vertex(center,radial,r+.020*width,shade,0)
        if (k) batch.join(5)
      }
    }
  }
}

function flare(scene,map) {
  const sprite=new T.Sprite(new T.SpriteMaterial({
    map,transparent:true,depthWrite:false,depthTest:false,blending:T.AdditiveBlending,toneMapped:false
  }))
  sprite.visible=false
  sprite.renderOrder=6
  scene.add(sprite)
  return sprite
}

class Contact {
  constructor(scene,map) {
    this.glow=flare(scene,map)
    this.glint=flare(scene,map)
    this.point=new T.Vector3()
    this.x=new T.Vector3()
    this.y=new T.Vector3()
    this.particles=Array.from({length:42},()=>({v:new T.Vector3()}))
    this.reset()
  }

  reset() {
    this.start=-Infinity
    this.glow.visible=this.glint.visible=false
  }

  hit(point,direction,power,block,mine,now) {
    this.start=now
    this.power=sat(power)
    this.block=block
    // The player's guard sits farther from the lens than their face.
    // Give the wave room to fan out around the knuckles at that depth.
    this.size=(mine ? 1 : block ? .82 : .46)*(.72+.35*this.power)
    this.color=block?cyan:gold
    this.hot=block?frosted:whiteHot
    this.angle=random()*PI
    normal.copy(direction).normalize()
    if (!normal.lengthSq()) normal.set(0,0,mine?-1:1)
    basis(normal,this.x,this.y)
    this.point.copy(point)
    this.point.z+=(!mine && block ? .115 : .036)*this.size
    this.glow.position.copy(point)
    this.glow.material.color.copy(this.color)
    this.glint.position.copy(point)
    this.glint.material.color.copy(this.hot)
    this.glint.material.rotation=.36*(random()-.5)
    for(let i=0;i<this.particles.length;i++) {
      const s=this.particles[i]
      const angle=i*2.4+this.angle+random()*.48
      // Light droplets hang in the air longer than incandescent fragments.
      const drop=s.drop=!block && i%3===1
      s.age=.005+random()*.026
      s.life=(drop?.24:.1)+random()*(drop?.18:.15)
      s.width=drop ? .0016+.0028*random() : .001+.0025*random()
      const speed=(drop?1.15:1.55)+random()*(drop?1.65:2.5)
      s.v.copy(this.x).multiplyScalar(cos(angle)).addScaledVector(this.y,sin(angle))
      s.v.addScaledVector(normal,(block?-.3:.06)+random()*.37)
      s.v.multiplyScalar(speed)
      s.v.y+=drop?.88:.13
    }
  }

  wave(batch,t,lite) {
    const size=this.size, power=this.power
    const gain=(1-t)**2*(this.block?.94:.32+.68*power)
    const radius=size*(.074+(.16+power*.073)*(1-(1-t)**2))
    const count=lite?14:26
    const arcs=this.block||power>=.5 ? 2 : 1
    for(let j=0;j<arcs;j++) {
      for(let i=0;i<=count;i++) {
        const u=i/count
        const angle=this.angle+j*PI+(u-.5)*(this.block?3.11:2.71)+.28*t
        radial.copy(this.x).multiplyScalar(cos(angle)).addScaledVector(this.y,sin(angle))
        const width=sin(u*PI)*(1-t)*size
        const a=gain*sin(u*PI)
        const r=radius*(this.block ? 1-j*.08 : 1)+.016*width
        batch.vertex(this.point,radial,r-.047*width,this.color,0)
        batch.vertex(this.point,radial,r-.005*width,this.color,.45*a)
        batch.vertex(this.point,radial,r,this.hot,.97*a)
        batch.vertex(this.point,radial,r+.005*width,this.color,0)
        if (i) batch.join(4)
      }
    }
  }

  draw(batch,now,lite,reduced) {
    const t=max(0,(now-this.start)*.001)
    if (t>.42) return this.reset()
    const power=this.power, size=this.size*(reduced?.52:1)
    const pulse=1-sat(t/(.077+.056*power))
    this.glow.visible=pulse>0
    this.glint.visible=pulse>.24 && !reduced
    if(pulse>0) {
      this.glow.material.opacity=pulse*pulse*(reduced?.5:.94)
      this.glow.scale.setScalar(size*(.42+.21*power))
      this.glint.material.opacity=pulse**2
      this.glint.scale.set(size*(.65+.34*power),.04*size*pulse,1)
    }
    const wave=t/(this.block?.154:.125+.045*power)
    if(wave<1 && !reduced) this.wave(batch,wave,lite)
    const count=reduced?6:Math.round((14+28*power)*(lite?.56:1))
    for(let i=0;i<count;i++) {
      const s=this.particles[i]
      const remaining=1-t/s.life
      if (remaining<=0) continue
      const dt=t+s.age
      const gravity=s.drop ? 9.81 : 5
      const width=s.width*size*remaining**.48
      center.copy(this.point).addScaledVector(s.v,size*dt*(1-.47*dt))
      center.y-=size*gravity*dt*dt*.5
      normal.copy(s.v).multiplyScalar(1-.94*dt)
      normal.y-=gravity*dt
      radial.set(-normal.y,normal.x,0).normalize()
      const alpha=sat(remaining*1.8)
      const c=s.drop ? water : this.hot
      const tail=s.drop ? sky : this.color
      // Two tapered triangles with a luminous shoulder at the leading end.
      batch.vertex(center,normal,-size*(s.drop?.004:.024)*remaining,tail,0)
      batch.vertex(center,radial,-width,c,alpha)
      batch.vertex(center,radial,width,c,alpha)
      batch.vertex(center,normal,size*.002,c,alpha)
      batch.join(2)
    }
  }
}

export class Effects {
  constructor(scene,glowMap) {
    this.batch=new Batch(scene)
    this.trails=Array.from({length:4},(_,i)=>new Wake(i))
    this.contacts=Array.from({length:3},()=>new Contact(scene,glowMap))
    this.next=0
  }

  track(index,worldPosition,now,power,active) {
    this.trails[index].track(worldPosition,now,power,active)
  }

  impact(point,direction,power,block,mine,now) {
    this.contacts[this.next].hit(point,direction,power,block,mine,now)
    this.next=(this.next+1)%this.contacts.length
  }

  draw(now,lite,reducedMotion) {
    const b=this.batch
    b.n=b.count=0
    if (!reducedMotion) for (const trail of this.trails) trail.draw(b,now,lite)
    for (const hit of this.contacts) if (hit.start!==-Infinity) hit.draw(b,now,lite,reducedMotion)
    b.finish()
  }

  reset() {
    for (const trail of this.trails) trail.reset()
    for (const hit of this.contacts) hit.reset()
    this.batch.mesh.visible=false
    this.next=0
  }
}
