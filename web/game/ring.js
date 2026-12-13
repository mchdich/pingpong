import * as T from './three.js'
import { makeArena } from './arena.js'
import { makeBoxer } from './boxer.js'
import { makeGlove } from './glove.js'
import { softwareGL, simplify } from './low-cost.js'
import { lightRig } from './light.js'
import { Fighter, opponentPose, viewPose, firstPerson, clamp } from './kinematics.js'

const { sin, cos, round, max, min, PI } = Math
const sides = [-1,1]
const flashPosition = new T.Vector3()
const axis = new T.Vector3(0,1,0)
const stroke = new T.Vector3()
function glowTexture() {
  const image=document.createElement('canvas')
  image.width=image.height=128
  const ctx=image.getContext('2d')
  const falloff=ctx.createRadialGradient(64,64,0,64,64,64)
  for (const [t,a] of [[0,1],[.17,.84],[.34,.49],[.6,.11],[1,0]]) {
    falloff.addColorStop(t,'rgba(255,255,255,'+a+')')
  }
  ctx.fillStyle=falloff
  ctx.fillRect(0,0,128,128)
  return new T.CanvasTexture(image)
}

function glow(map,x,y,z,width,height=width) {
  const material = new T.SpriteMaterial({
    map,transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false
  })
  const sprite=new T.Sprite(material)
  sprite.position.set(x,y,z)
  sprite.scale.set(width,height,1)
  return sprite
}

// A rim bound to each hand's surface remains visible when the wrist
// light is facing away. It reuses the existing glove shader and draw.
function lightRim(mesh,rim) {
  mesh.material=mesh.material.clone()
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.gloveEdge={value:rim}
    shader.fragmentShader='uniform vec3 gloveEdge;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float angle = 1.0 - abs(dot(normal,normalize(vViewPosition)));
       outgoingLight += gloveEdge * (angle * angle * angle);
       #include <opaque_fragment>`
    )
  }
}

function hand(side,blue,map,lite) {
  const glove = makeGlove(side,blue,lite)
  glove.rim=new T.Color(0)
  for(const mesh of glove.root.children) {
    if(mesh.name==='back'||mesh.name==='digit') lightRim(mesh,glove.rim)
  }
  glove.halo=glow(map,0,0,0,.59)
  glove.root.add(glove.halo)
  return glove
}

// The player wears the same armor with a crimson corner color.
function sleeve(parent,limb) {
  const unit=limb.clone()
  unit.traverse(mesh=>{
    if (!mesh.isMesh) return
    mesh.geometry=mesh.geometry.clone()
    const c=mesh.geometry.getAttribute('color')
    if (c) for(let i=0;i<c.count;i++) {
      if (c.getZ(i)>c.getX(i)*3.5) c.setXYZ(i,c.getZ(i),c.getX(i)*.5,c.getY(i)*.42)
    }
    if (mesh.material.emissiveIntensity && mesh.material.emissive?.b>0) {
      mesh.material=mesh.material.clone()
      mesh.material.emissive.setHex(0xff2222)
    }
  })
  parent.add(unit)
  return unit
}

// Two reusable particle pools let simultaneous impacts resolve independently.
class Sparks {
  constructor(scene,texture) {
    this.cloud = new T.InstancedMesh(new T.BoxGeometry(.004,1,.004),
      new T.MeshBasicMaterial({color:0xffffff,toneMapped:false}),46)
    this.node = new T.Object3D()
    this.cloud.frustumCulled=false
    this.cloud.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.flash=glow(texture,0,0,0,.86)
    this.flare=glow(texture,0,0,0,1.43,.098)
    this.flash.visible=this.flare.visible=this.cloud.visible=false
    scene.add(this.cloud,this.flash,this.flare)
    this.paths=Array.from({length:this.cloud.count},(_,n)=>{
      const a=n*2.39996
      return new T.Vector3(cos(a),sin(a),Math.random()*.55-.22).multiplyScalar(.36+Math.random()*1.3)
    })
  }

  start(position,hit,lite) {
    this.event=hit
    const color=hit.block ? 0x3ae6ff : 0xff992f
    this.flash.position.copy(position)
    this.flare.position.copy(position)
    this.flash.material.color.setHex(color)
    this.flare.material.color.setHex(color)
    this.cloud.material.color.setHex(hit.block ? 0xa5fcff : 0xffda89)
    this.cloud.count=lite?15:hit.force>.95?46:31
    this.cloud.visible=this.flash.visible=this.flare.visible=true
  }

  draw(now) {
    if(!this.event) return
    const t=clamp((now-this.event.start)/390)
    if(t>=1){
      this.cloud.visible=this.flash.visible=this.flare.visible=false
      this.event=null
      return
    }
    this.flash.material.opacity=max(0,1-t*3.15)
    this.flare.material.opacity=max(0,1-t*4)
    const size=(1-t)**2
    for(let i=0;i<this.cloud.count;i++){
      const v=this.paths[i]
      const m=this.node
      m.position.copy(this.flash.position).addScaledVector(v,(.055+t*.45)*this.event.force)
      m.position.y-=t*t*.29
      stroke.copy(v)
      stroke.y-=t*.88
      m.quaternion.setFromUnitVectors(axis,stroke.normalize())
      m.scale.set(size,.079*size*this.event.force,size)
      m.updateMatrix()
      this.cloud.setMatrixAt(i,m.matrix)
    }
    this.cloud.instanceMatrix.needsUpdate=true
  }
}

export class Ring {
  constructor(canvas) {
    this.canvas=canvas
    this.lite=navigator.hardwareConcurrency<=4 || navigator.deviceMemory<=4
    this.density=this.lite ? 2 : 3
    this.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
    const context=canvas.getContext('webgl2',{alpha:false,antialias:!this.lite,powerPreference:'high-performance',stencil:false})
    if(!context) throw new Error('A WebGL 2 context is required')
    this.software=softwareGL(context)
    if(this.software) this.lite=true
    this.renderer=new T.WebGLRenderer({canvas,context})
    const camera=this.camera=new T.PerspectiveCamera(55,1,.038,37)
    const scene=this.scene=new T.Scene()
    scene.add(camera)
    lightRig(scene,this.renderer,this.software)
    this.stage=makeArena(scene,this.software)
    const glowMap=glowTexture()
    const model=this.model=makeBoxer()
    scene.add(model.root)
    model.gloves=sides.map(side=>{
      const glove=hand(side,true,glowMap,this.lite)
      model.root.add(glove.root)
      return glove
    })
    this.visor=glow(glowMap,0,.032,.168,.38,.112)
    this.visor.material.color.setHex(0x37cfff)
    this.visor.material.opacity=.42
    model.head.add(this.visor)
    const arms=this.arms=new T.Group()
    camera.add(arms)
    this.hands=sides.map(side=>{
      const glove=hand(side,false,glowMap,this.lite)
      glove.cap=new T.Mesh(new T.SphereGeometry(.094,20,12),
        new T.MeshStandardMaterial({color:0x1a1b23,metalness:.44,roughness:.53}))
      arms.add(glove.root,glove.cap)
      glove.fore=sleeve(arms,model.fore[side<0 ? 0 : 1])
      glove.upper=sleeve(arms,model.upper[side<0 ? 0 : 1])
      return glove
    })
    if(this.software) simplify(model.root,arms)
    this.sparks=[new Sparks(scene,glowMap),new Sparks(scene,glowMap)]
    const shadow=this.shadow=new T.Mesh(new T.PlaneGeometry(1.85,1.34),new T.MeshBasicMaterial({
      color:0x010208,transparent:true,map:glowMap,depthWrite:false,opacity:.95
    }))
    shadow.rotation.x=-PI/2
    shadow.position.set(0,.007,-.65)
    scene.add(shadow)
    this.cursor={x:0,y:0}
    window.addEventListener('pointermove',e=>{
      if(this.mode!=='lobby'||this.reduced||e.pointerType!=='mouse') return
      this.cursor.x=e.clientX/innerWidth-.5
      this.cursor.y=e.clientY/innerHeight-.5
    },{passive:true})
    this.mouse=new T.Vector2()
    const size=()=>{
      this.width=canvas.clientWidth||innerWidth
      this.height=canvas.clientHeight||innerHeight
      this.dirty=true
    }
    this.observer=new ResizeObserver(size)
    this.observer.observe(canvas)
    size()
    this.reset()
  }

  reset() {
    this.me=new Fighter()
    this.opponent=new Fighter()
    this.last=null
    this.mode=''
    for(const pool of this.sparks) pool.draw(Infinity)
  }

  setLite(lite,density) {
    this.lite=lite||this.software
    if (density!==this.density) this.dirty=true
    this.density=density
  }

  state(me,opponent) {
    this.me.target=me
    this.opponent.target=opponent
  }

  punch(mine,hand,delay,x,y,power) {
    const fighter=mine?this.me:this.opponent
    fighter.strike(hand,delay,x,y,power,performance.now())
  }

  impact(mine,hand,result,damage) {
    if(result==='dodge') return
    const victim=mine?this.opponent:this.me
    const shot=(mine?this.me:this.opponent).shot
    const block=result==='block'
    const side=(hand==='l' ? 1 : -1)*(mine?1:-1)
    const force=block ? .6 : clamp(.46+(shot?.power||0)*.54+damage/60,.48,1.32)
    const hit=victim.hit={block,side,force,start:performance.now()}
    if(mine){
      this.model.head.getWorldPosition(flashPosition)
      flashPosition.x+=side*.047
      flashPosition.z+=block ? .41 : .21
      if(block) flashPosition.y-=.07
    } else {
      flashPosition.set(-side*.086,-.032,-.35).applyMatrix4(this.camera.matrixWorld)
    }
    this.sparks[mine?0:1].start(flashPosition,hit,this.lite)
  }

  begin(now,mode) {
    const camera=this.camera
    if(this.dirty || mode!==this.mode){
      this.mode=mode
      this.dirty=false
      const w=this.width,h=this.height
      const maxPixels=this.density===3 ? 2180000 : this.density===2 ? 890000 : this.density===1.5 ? 465000 : 240000
      const pixels=this.software ? (this.density>=2 ? 210000 : this.density===1.5 ? 141000 : 96000) : maxPixels
      const scale=min(devicePixelRatio||1,Math.sqrt(pixels/(w*h)))
      const rw=max(1,round(w*scale)), rh=max(1,round(h*scale))
      if(this.canvas.width!==rw||this.canvas.height!==rh) this.renderer.setSize(rw,rh,false)
      camera.aspect=w/h
      camera.fov=mode==='lobby' ? 43 : mode==='mirror' ? 50 : 55+max(0,1.22-camera.aspect)*33
      camera.updateProjectionMatrix()
      this.arms.visible=mode==='play'
    }
    const dt=this.last===null?16:min(150,now-this.last)
    this.last=now
    return dt
  }

  render(now) {
    this.stage(now*.001,this.lite)
    this.shadow.position.x=this.model.hips.position.x*.5
    this.visor.material.opacity=.38+this.opponent.impact*.4
    for(const pool of this.sparks) pool.draw(now)
    this.renderer.render(this.scene,this.camera)
  }

  lobby(now) {
    if(this.mode==='lobby' && now-this.last<(this.lite ? 47 : 31)) return
    this.begin(now,'lobby')
    const {camera,model}=this
    const t=this.reduced ? 1 : now*.001
    const portrait=camera.aspect<=1
    const offset=.042*sin(t*.52)
    this.mouse.lerp(this.cursor,.095)
    const depth=portrait ? .98+.22/camera.aspect : .68+max(0,1.59-camera.aspect)*.42
    camera.position.set(-.415+offset+this.mouse.x*.165,1.455+offset-this.mouse.y*.087,depth+.053*cos(t*.46))
    camera.lookAt(0,portrait ? 1.59 : 1.49,-.65)
    // Shift the optical center for the invite controls without distorting
    // the silhouette at the edge of a wide display.
    camera.projectionMatrix.elements[8]=portrait ? 0 : -clamp(.47*camera.aspect/1.65,.35,.52)
    camera.projectionMatrix.elements[9]=portrait ? -.32 : 0
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    opponentPose(model,this.opponent,t,false,true)
    this.render(now)
  }

  drawMirror(now,rig,guarded) {
    const dt=this.begin(now,'mirror')
    const {camera,opponent,model}=this
    camera.position.set(0,1.61,camera.aspect<=1 ? 1.58 : 1.04)
    camera.lookAt(0,1.415,-.65)
    if (camera.aspect<=1) {
      camera.projectionMatrix.elements[9]=-.3
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
    opponent.target={rig,camera:true,guard:Number(guarded)}
    opponent.advance(now,dt,true)
    opponentPose(model,opponent,now*.001,true)
    this.render(now)
  }

  draw(now) {
    const dt=this.begin(now,'play')
    const {me,opponent,camera}=this
    me.advance(now,dt,true)
    opponent.advance(now,dt,false)
    const t=now*.001
    const shake=this.reduced?0:me.impact*.022+me.block*.008+opponent.impact*.004
    viewPose(camera,me,t,camera.aspect,shake)
    opponentPose(this.model,opponent,t)
    firstPerson(this.hands,me,t,camera.aspect)
    this.render(now)
  }
}
