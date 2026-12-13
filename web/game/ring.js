import * as T from './three.js'
import { Effects } from './effects.js'
import { reverse, duration } from './physics.js'
import { makeArena } from './arena.js'
import { makeBoxer } from './boxer.js'
import { makeGlove } from './glove.js'
import { softwareGL, simplify } from './low-cost.js'
import { lightRig } from './light.js'
import { Fighter, opponentPose, viewPose, firstPerson, clamp } from './kinematics.js'

const { sin, cos, round, max, min, PI } = Math
const sides = [-1,1]
const flashPosition = new T.Vector3()
const movement = new T.Vector3()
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
    scene.add(arms)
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
    this.effects=new Effects(scene,glowMap)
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
    this.entered=null
    this.nextSwing=0
    this.effects.reset()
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

  punch(mine,hand,delay,power,kind) {
    const fighter=mine?this.me:this.opponent
    fighter.strike(hand,delay,power,kind,performance.now())
  }

  impact(mine,{hand,result,damage,power,kind,zone,point,direction,elapsed}) {
    if(result!=='block' && result!=='hit') return
    const now=performance.now()
    const victim=mine?this.opponent:this.me
    const striker=mine?this.me:this.opponent
    const block=result==='block'
    striker.contact(hand,now,block,elapsed)
    flashPosition.fromArray(mine?point:reverse(point))
    stroke.fromArray(mine?direction:reverse(direction))
    const side=(hand==='l'?1:-1)*(mine?1:-1)
    const force=block?.43+.44*power:clamp(.32+power*.56+damage/36,.42,1.4)
    const twist=clamp(stroke.x*.89+side*(kind==='hook'?.64:.31),-1.32,1.32)
    const lift=kind==='uppercut'?.93:clamp(stroke.y,0,.68)
    victim.hit={block,body:zone==='body',side:twist,lift,force,start:now}
    this.effects.impact(flashPosition,stroke,power,block,mine,now)
  }

  trace(now) {
    for(let i=this.arms.visible?0:2;i<4;i++){
      const mine=i<2
      const slot=i%2
      const f=mine?this.me:this.opponent
      const hand=(mine?this.hands:this.model.gloves)[slot]
      // The blue corner faces us, reversing the hand order on screen.
      const shot=f.shots[(mine?slot:1-slot)?'r':'l']
      hand.root.getWorldPosition(movement)
      this.effects.track(i,movement,now,shot?.power||0,!!shot && shot.t<1.06 && !shot.stop)
    }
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
    this.shadow.position.z=-.65-.92*this.opponent.ko
    this.shadow.scale.y=1+1.38*this.opponent.ko
    this.visor.material.opacity=.38+this.opponent.impact*.4
    this.effects.draw(now,this.lite,this.reduced)
    this.renderer.render(this.scene,this.camera)
  }

  lobby(now) {
    if(this.mode==='lobby' && now-this.last<(this.lite ? 31 : 15)) return
    const dt=this.begin(now,'lobby')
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
    // Show the same continuous movement and depth before the camera
    // starts. Keep the boxer still for players who reduce motion.
    if(!this.reduced) {
      this.entered ??= now
      const beat=(now-this.entered)%6900
      if(this.nextSwing>=3 && beat<800) this.nextSwing=0
      if(this.nextSwing<3 && beat>=[1230,1690,4670][this.nextSwing]) {
        const hand=this.nextSwing===1?'l':'r'
        const kind=this.nextSwing===2?'hook':'straight'
        const delay=duration(hand,kind)
        this.opponent.strike(hand,delay*1.36,.52,kind,now)
        this.nextSwing++
      }
      const slip=sin(PI*clamp((beat-3600)/1060))
      this.opponent.target={x:.34*slip+.066*sin(t*2.2),y:.34*slip}
      this.opponent.advance(now,dt,false)
    }
    opponentPose(model,this.opponent,t,false,true)
    if(!this.reduced) this.trace(now)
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
    const shake=this.reduced?0:me.impact*.014+me.block*.007+opponent.impact*.007
    viewPose(camera,me,t,camera.aspect,shake,this.reduced,opponent.ko)
    opponentPose(this.model,opponent,t,false,false,me)
    firstPerson(this.hands,me,t,opponent)
    this.trace(now)
    this.render(now)
  }
}
