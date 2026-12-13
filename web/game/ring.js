import { sprites } from './sprites.js'

const { sin, cos, PI, round, min, max, hypot } = Math
const clamp = (x, lo=0, hi=1) => min(hi, max(lo, x))
const mix = (a, b, t) => a + (b-a) * t
const smooth = t => t*t*(3-2*t)
const neutral = { x:0, y:0, lx:.25, ly:.45, rx:.75, ry:.45, guard:0 }
const restingRig = [0,0,0, 0,.43,0, -.43,.3,0,-.56,1, .43,.3,0,.56,1]
const axes = Object.keys(neutral)
const sides = [-1, 1]
const handIndices = [6,11]
const height = 260
const fit = width => clamp(width/220, .77, 1)
const slip = width => clamp(width/233, .57, 1)
const shot = (hand, delay, aimX, aimY, power) => ({
  hand, delay, aimX, aimY, power:clamp(power), start:performance.now(), coil:0, reach:0, time:0
})
const heavy = .75

function player() {
  return {
    target:neutral, pose:{...neutral}, shot:null, fall:null, hands:[{},{}],
    hit:null, shock:0, guardHit:0, ko:0
  }
}

// Interpolate only toward measured joints. A punch or block event may
// light the gloves, but it must never move the hands of a tracked fighter.
function updateRig(f, target, dt, local) {
  if (target?.length !== 16) {
    f.rig = null
    return
  }
  if (!f.rig) {
    f.rig = Float64Array.from(target)
    return
  }
  const k = 1 - Math.exp(-dt/(local ? 18 : 32))
  for (let i=0; i<16; i++) f.rig[i] += (target[i]-f.rig[i])*k
}

function animate(f, now, dt, local) {
  // A state update can arrive just before the first camera packet.
  // Keep a camera user still while waiting for that sample.
  const target = f.target.rig ?? (f.target.camera ? f.rig ?? restingRig : null)
  updateRig(f,target,dt,local)
  const k = 1 - Math.exp(-dt/(local ? 25 : 48))
  for (const axis of axes) {
    const value = f.target[axis] ?? neutral[axis]
    f.pose[axis] += (value - f.pose[axis]) * k
  }
  if (f.target.hp === 0 && f.fall == null) f.fall = now
  f.ko = f.fall == null ? 0 : clamp((now-f.fall-90)/620)
  const s = f.shot
  if (s) {
    const age = max(0, now - s.start)
    const t = s.time = age / s.delay
    if (f.rig) {
      if (age > s.delay + 130) f.shot = null
    } else {
      // Only keyboard players use a synthetic trajectory.
      const extend = (local ? .28 : .47) + (s.power-.5)*.14
      const hold = 18 + 28*s.power
      s.reach = t <= 1 ? smooth(clamp((t-extend)/(1-extend))) : 1 - smooth(clamp((age-s.delay-hold)/147))
      s.coil = smooth(clamp(t/extend*1.42)) * (1 - smooth(clamp((t-extend)/.36)))
      if (age > s.delay + hold + 147) f.shot = null
    }
  }
  if (f.hit) {
    const t = clamp((now - f.hit.start)/355)
    const decay = (1-t)**2
    f.shock = f.hit.block ? 0 : decay * f.hit.force
    f.guardHit = f.hit.block ? decay : 0
    if (t === 1) f.hit = null
  }
}

function blit(ctx, image, x, y, tilt=0, sx=1, sy=sx) {
  const c = cos(tilt), s = sin(tilt)
  ctx.save()
  ctx.transform(c*sx, s*sx, -s*sy, c*sy, x, y)
  ctx.drawImage(image.bitmap,-image.x0,-image.y0,image.w,image.h)
  ctx.restore()
}

function arm(ctx, image, x, y, tx, ty, width, length, trim=0) {
  const dx = tx - x, dy = ty - y
  blit(ctx, image, x, y, Math.atan2(-dx,dy), width, max(.13,(hypot(dx,dy)-trim)/length))
}

function fist(ctx, art, glove, fighter, strike, x, y, tilt, side, size) {
  const guarded = fighter.target.guard >= .62 || fighter.guardHit > .1
  const charged = strike && strike.power >= heavy && (fighter.rig ? strike.time < 1.15 : strike.coil + strike.reach > .15)
  const rim = charged ? art.fire : guarded ? art.shield : null
  if (rim) {
    const spread = size * (1 + fighter.guardHit*.09)
    blit(ctx,rim,x,y,tilt,-side*spread,spread)
  }
  blit(ctx,glove,x,y,tilt,-side*size,size)
}

function ray(ctx, x, y, dx, dy, half) {
  const r = half / max(1, hypot(dx,dy))
  ctx.moveTo(x+dy*r, y-dx*r)
  ctx.lineTo(x+dx, y+dy)
  ctx.lineTo(x-dy*r, y+dx*r)
}

function streak(ctx, x, y, dx, dy, half, color) {
  ctx.fillStyle = color
  ctx.beginPath()
  ray(ctx,x,y,dx,dy,half)
  ctx.fill()
}

function warning(ctx, x, y, t, side, size=1) {
  // A pulsing flare and a high-contrast exclamation signal the wind-up.
  const pulse = sin(t*21)
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(size,size)
  ctx.globalAlpha = clamp((.73-t)*10)
  ctx.fillStyle = '#ffcc39'
  ctx.beginPath()
  for (let i=0; i<11; i++) {
    const a = PI*2*i/11 + t*.7
    const r = 37 + pulse*4 + 9*(i%2)
    ray(ctx, cos(a)*18, sin(a)*18, cos(a)*(r-18), sin(a)*(r-18), 5)
  }
  ctx.fill()
  ctx.strokeStyle = '#fffbc5'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(0,0,31+pulse*2,0,2*PI)
  ctx.stroke()
  ctx.translate(17*side,-40+pulse*2)
  ctx.rotate(.14*side)
  ctx.fillStyle = '#200d31'
  ctx.fillRect(-5,-13,10,17)
  ctx.fillRect(-4,3,8,8)
  ctx.fillStyle = '#fff795'
  ctx.fillRect(-3,-11,6,8)
  ctx.fillRect(-2,-3,4,5)
  ctx.fillRect(-2,5,4,4)
  ctx.restore()
}

// A short rush of air follows the punch, including when it misses.
function rush(ctx, width, amount) {
  if (amount <= .52) return
  ctx.save()
  ctx.globalAlpha = (amount - .52)*.72
  ctx.fillStyle = '#fff8cd'
  ctx.beginPath()
  for (let i=0; i<31; i++) {
    const a = 2*PI*i/31
    const x = width/2*cos(a), y = height/2*sin(a)
    const inner = 1.16 - amount * (.22 + (i*17 % 23)/75)
    ray(ctx,width/2+x*inner,height/2+y*inner,x*.65,y*.65,1+i%3)
  }
  ctx.fill()
  ctx.restore()
}

// The tracked body is one calibrated coordinate system. The webcam
// mirror has sign +1 and the opponent facing us has sign -1. Hands,
// elbows, shoulders and nose are projected from their own samples.
function trackedBoxer(ctx, art, f, width, sign) {
  const r = f.rig, scale = fit(width), span = 106
  const nx = sign*r[0]*span, ny = 86+r[1]*span, roll = sign*r[2]
  const cx = sign*r[3]*span, cy = 78+r[4]*span, tilt = sign*r[5]
  const c = cos(tilt), s = sin(tilt)
  ctx.save()
  ctx.translate(width/2,(1-scale)*218 + f.ko*f.ko*238)
  ctx.rotate(f.ko*.8)
  ctx.scale(scale,scale)
  blit(ctx,art.chest,cx,cy,tilt)
  blit(ctx,art.shorts,cx-s*79,cy+c*79,tilt*.55)
  arm(ctx,art.neck,nx,ny,cx,cy-1,1,49)
  for (const i of handIndices) {
    const side = i===6 ? -sign : sign
    const sx = cx+side*c*53, sy = cy+side*s*53+4
    arm(ctx,art.upperArm,sx,sy,sign*r[i+3]*span,86+r[i+4]*span,-side,69)
  }
  const expression = f.shock>.08 || f.ko ? art.hurt : max(r[8],r[13])>.65 ? art.attack : art.idle
  // Pivot the face about the tracked nose rather than the top of the hair.
  blit(ctx,expression,nx+sin(roll)*42,ny-cos(roll)*42,roll)
  for (const i of handIndices) {
    const side = i===6 ? -sign : sign
    const x = sign*r[i]*span, y = 86+r[i+1]*span
    const ex = sign*r[i+3]*span, ey = 86+r[i+4]*span
    const reach = clamp(r[i+2])
    const size = .9 + 1.34*reach*reach
    const angle = Math.atan2(x-ex,ey-y)
    const strike = f.shot?.hand === (i===6 ? 'l' : 'r') ? f.shot : null
    arm(ctx,art.forearm,ex,ey,x,y,side*(1+.2*reach),53,29*size)
    stageHand(f,i,x,y,angle,side,size,strike)
  }
  trackedHands(ctx,art,f,art.blue,r[8]>r[13])
  ctx.restore()
}

// Paint both fists on top of both forearms, sorted back-to-front by
// reach. Cache these joints so crossed hands do not allocate each frame.
function stageHand(f,i,x,y,tilt,side,size,strike) {
  const hand = f.hands[i===6 ? 0 : 1]
  hand.x = x
  hand.y = y
  hand.tilt = tilt
  hand.side = side
  hand.size = size
  hand.strike = strike
}

function trackedHands(ctx,art,f,glove,leftNear) {
  for (let i=0; i<2; i++) {
    const {x,y,tilt,side,size,strike} = f.hands[leftNear ? 1-i : i]
    if (glove === art.blue && strike && strike.time < .73) warning(ctx,x,y,strike.time,side,size)
    fist(ctx,art,glove,f,strike,x,y,tilt,side,size)
  }
}

// First-person projection from the tracked head. Depth changes only
// perspective, with no target lock, hand clamping, or cross-body limits.
function trackedGloves(ctx,art,me,width) {
  const r = me.rig, span = clamp(width*.47,130,233)
  const base = clamp(width/245,.97,1.62)
  const roll = r[5]
  for (const i of handIndices) {
    const side = i===6 ? -1 : 1
    const reach = clamp(r[i+2]), perspective = 1/(1+reach*.72)
    const x = width/2 + (r[i]-r[0])*span*perspective
    const y = 116 + (r[i+1]-r[1])*min(span,143)*perspective + 135*me.ko
    const ex = width/2 + (r[i+3]-r[0])*span*1.13
    const ey = 116 + (r[i+4]-r[1])*min(span,158)*1.13 + 135*me.ko
    const size = base*perspective
    const tilt = Math.atan2(x-ex,ey-y)
    const strike = me.shot?.hand === (i===6 ? 'l' : 'r') ? me.shot : null
    if (ey < height+45) {
      // The first-person camera sits ahead of the shoulders. Project
      // them below the near plane so ducking never exposes a cut end.
      const sx = width/2 + (r[3]+side*cos(roll)*.5-r[0])*span*2.35
      const sy = height+96 + (r[4]+side*sin(roll)*.5-r[1]-.43)*span*.34
      arm(ctx,art.upperArm,sx,sy,ex,ey,-side*base*(1.13-.38*reach),69)
    }
    arm(ctx,art.forearm,ex,ey,x,y,side*size*1.25,57,min(39*size,hypot(ex-x,ey-y)*.56))
    stageHand(me,i,x,y,tilt,side,size,strike)
  }
  trackedHands(ctx,art,me,art.red,r[8]<r[13])
}

function opponent(ctx, art, fighter, pov, clock, center, width) {
  const { pose:p, hit, shot:s, shock, ko } = fighter
  const swing = s ? (s.hand === 'l' ? 1 : -1) : 0
  const power = s?.reach || 0, pull = s?.coil || 0
  const recoil = shock * (hit?.dir || 0)
  const guard = max(p.guard, fighter.guardHit, pov.shot?.block ? pov.shot.reach : 0)
  const breath = sin(clock*3)
  const bob = sin(clock*5.6)
  const dx = 5*sin(clock*2.5) - p.x*53*slip(width) + swing*(pull*6-power*10) + recoil*12
  const dy = 46 + bob*2 + breath + p.y*48 - 6*shock + power*4
  const scale = fit(width) * (1 - .052*shock + .06*power)
  const chestX = dx*.63, chestY = dy+73-p.y*14
  const lean = dx*.005 - recoil*.14
  const waistX = chestX - 75*lean, waistY = chestY+79-p.y*12
  ctx.save()
  ctx.translate(center,(1-scale)*218 + ko*ko*225)
  ctx.rotate(ko*.68)
  ctx.scale(scale,scale)
  blit(ctx, art.chest, chestX, chestY, lean, 1+breath*.012, 1-p.y*.16)
  blit(ctx, art.shorts, waistX, waistY, lean*.55)
  const arms = []
  // The rear hand moves first in the painter's order when arms cross.
  for (const side of sides) {
    const striking = side === swing
    const reach = striking ? power : 0, coil = striking ? pull : 0
    const px = side < 0 ? .75-p.rx : .25-p.lx
    const py = side < 0 ? p.ry-.45 : p.ly-.45
    const offset = clamp(52 + px*side*79,26,93)*mix(.8,1,slip(width))
    let x = dx*.78 + side*(mix(offset,40,guard)+coil*11+fighter.guardHit*7)
    let y = dy + mix(83+py*93+side*6+sin(clock*6+side)*3,65,guard) - 14*coil
    y += shock*16 + 53*ko
    // Opponent aims at the player's face. Slipping or ducking moves the
    // camera off this line, carrying a missed punch past the viewer.
    if (striking) {
      // Always lift a low hand into view during the tell.
      y = mix(y,min(y,dy+54),coil)
      x = mix(x,(s.aimX - pov.pose.x)*92 + pov.pose.x*27*slip(width) + side*8, reach)
      y = mix(y,111+(s.aimY-pov.pose.y)*96 + pov.pose.y*28, reach) - sin(reach*PI)*9
    }
    const shoulderX = chestX + side*(53 - reach*13)
    const shoulderY = chestY + side*lean*51 + 4 - 14*reach
    const elbowX = mix(shoulderX,x,.44) + side*(11+coil*18-5*guard)
    const elbowY = mix(shoulderY+69+py*24-guard*17, y+38, reach)
    arm(ctx, art.upperArm, shoulderX, shoulderY, elbowX, elbowY, -side, 69)
    arms.push({ x,y,elbowX,elbowY,side,coil,reach,striking })
  }
  const face = shock>.1 || ko ? art.hurt : power+pull>.33 ? art.attack : art.idle
  blit(ctx, face, dx, dy, lean*.52+recoil*.21+ko*.32)
  if (swing < 0) arms.reverse()
  for (const { x,y,elbowX,elbowY,side,coil,reach,striking } of arms) {
    const tilt = clamp(Math.atan2(elbowX-x,elbowY-y),-.55,.55) - side*(.07+.18*reach)
    const size = 1 - coil*.1 + reach**2 * (1.22 + .64*(s?.power ?? .5))
    arm(ctx,art.forearm,elbowX,elbowY,x,y,side*(1+reach*.23),53,26)
    if (striking && s.time < .73) warning(ctx,x,y,s.time,side)
    fist(ctx,art,art.blue,fighter,striking && s,x,y,tilt,side,size)
  }
  ctx.restore()
}

function gloves(ctx, art, me, opponent, clock, center, width) {
  const { pose:p, shot:s, shock, ko } = me
  const attack = s ? (s.hand === 'l' ? -1 : 1) : 0
  const guard = max(p.guard, me.guardHit, opponent.shot?.block ? opponent.shot.reach : 0)
  const spread = min(width*.31,165)
  const base = clamp(width/235, .96, 1.68)
  // Render the punching hand last.
  for (const order of sides) {
    const side = order * (attack || 1)
    const reach = order > 0 ? s?.reach || 0 : 0
    const coil = order > 0 ? s?.coil || 0 : 0
    const px = side < 0 ? p.lx-.25 : p.rx-.75
    const py = (side < 0 ? p.ly : p.ry) - .45
    const raised = mix(192+py*115+side*6,154-13*me.guardHit,guard) + 5*sin(clock*4.8+side)
    const lateral = clamp(spread + side*px*width*.54, spread*.58, spread*1.33)
    const origin = mix(lateral,base*43,guard)+me.guardHit*12
    let x = center + side*(origin+coil*12) + sin(clock*3.6)*4 - p.x*9
    let y = raised + coil*6 + shock*28 + me.guardHit*10 + ko*150
    const size = mix(base+coil*.12, .86 + .24*(s?.power ?? .5), reach)
    if (reach) {
      x = mix(x,center + side*9 - (s.aimX*52*fit(width)+p.x*29)*slip(width),reach)
      y = mix(y,218 - (131-s.aimY*45)*fit(width) - p.y*27,reach) - sin(reach*PI)*16
    }
    const tilt = -side*mix(.26+coil*.15+.05*guard,.62,reach) + sin(clock*3+side)*.03
    const baseX = center + side*(spread+38)
    const wristX = x - sin(tilt)*size*43
    const wristY = y + cos(tilt)*size*43
    arm(ctx, art.forearm, baseX, 305, wristX, wristY, side*size*1.32, 57)
    if (reach>.18 && reach<.99 && s.time<1) {
      streak(ctx, x+side*24,y+4, side*77,78,5,'#ffcf647f')
      streak(ctx, x+side*12,y+36, side*58,90,5,'#ff6a394f')
    }
    fist(ctx,art,art.red,me,order > 0 && s,x,y,tilt,side,size)
  }
}

function burst(ctx, effect, age, width, lite) {
  const { mine, block, dir, force, aimX, aimY, povX, povY } = effect
  const gold = block ? '#3aeaff' : '#ffd040'
  const core = block ? '#d8ffff' : '#fff8bd'
  const t = clamp(age/405)
  const x = effect.x ?? width/2 + (mine ? -(aimX*52*fit(width)+povX*29)*slip(width)-dir*12 : dir*21)
  const y = effect.y ?? (mine ? 218 - (136-aimY*45)*fit(width) - povY*27 : 114)
  ctx.save()
  ctx.translate(x,y)
  // The brief hexagonal ripple belongs to blocks. A loud hit instead
  // sends a gold ring out from the contact point.
  if (age < 178 && (block || effect.power >= heavy)) {
    const progress = clamp(age/178)
    const radius = 20 + (1-(1-progress)**2) * (block ? 36 : 50)
    ctx.globalAlpha = 1-progress
    ctx.strokeStyle = gold
    ctx.lineWidth = 5-3*progress
    ctx.beginPath()
    if (block) {
      for (let i=0; i<6; i++) ctx.lineTo(radius*sin(i*PI/3),radius*cos(i*PI/3))
      ctx.closePath()
    } else ctx.arc(0,0,radius,0,PI*2)
    ctx.stroke()
  }
  if (age<115) {
    ctx.globalAlpha = 1-age/115
    for (let i=0; i<22; i+=lite ? 2 : 1) {
      const a = i*PI/11
      const radius = (30 + (i*67)%61) * (.65+force*.32+t)
      streak(ctx,0,0,cos(a)*radius,sin(a)*radius,8, i%3 ? gold : core)
    }
  }
  ctx.globalAlpha = min(1,(1-t)*3)
  for (let i=0; i<(lite ? 11 : 34); i++) {
    const a = i*2.4
    const r = 13 + (1-(1-t)**2) * (35+(i*61)%93)
    const dx = cos(a)*r, dy = sin(a)*r*.85 + t*(t*53-26)
    if (i%3) {
      streak(ctx,dx,dy,-cos(a)*17*(1-t),-sin(a)*17*(1-t),i%2?2:1, i%5?gold:core)
    } else {
      ctx.fillStyle = i%2 ? '#ffffff' : core
      const size = 2+3*(1-t)
      ctx.fillRect(dx,dy,size,size)
    }
  }
  ctx.restore()
}

export class Ring {
  constructor(canvas, backgroundImage) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', {alpha:false})
    this.art = sprites()
    this.background = backgroundImage
    this.backdrop = document.createElement('canvas')
    this.lite = false
    this.density = 3
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    this.reduced = motion.matches
    motion.addEventListener('change', event => { this.reduced = event.matches })
    // Reading clientWidth in the drawing loop can force layout after HUD
    // updates. Cache the backing dimensions and only resize on a real change.
    this.dimensions = new ResizeObserver(([{contentRect}]) => {
      if (contentRect.width && contentRect.height) this.aspect = contentRect.width/contentRect.height
    })
    this.dimensions.observe(canvas)
    this.reset()
  }

  setLite(enabled, density = enabled ? 2 : 3) {
    if (this.density !== density) this.drawnAspect = null
    this.density = density
    this.lite = Boolean(enabled)
  }

  resize(aspect) {
    this.drawnAspect = aspect
    const density = this.density
    this.canvas.width = round(clamp(height*aspect,80,1400)*density)
    this.canvas.height = height*density
    const width = this.width = this.canvas.width/density
    this.ctx.setTransform(density,0,0,density,0,0)
    this.ctx.imageSmoothingEnabled = true
    this.stageWidth = null
    const shade = this.ctx.createRadialGradient(width/2,120,43,width/2,120,max(width*.57,185))
    shade.addColorStop(0,'#ec173600')
    shade.addColorStop(1,'#fb0037e0')
    this.vignette = shade
  }

  reset() {
    this.mirror = player()
    this.me = player()
    this.opponent = player()
    this.effects = []
    this.lastTime = null
  }

  state(me, opponent) {
    this.me.target = me
    this.opponent.target = opponent
  }

  punch(mine, hand, delayMs, aimX=0, aimY=0, power=.5) {
    const attacker = mine ? this.me : this.opponent
    attacker.shot = shot(hand,delayMs,aimX,aimY,power)
  }

  impact(mine, hand, result, damage) {
    const victim = mine ? this.opponent : this.me
    const s = (mine ? this.me : this.opponent).shot
    if (result === 'dodge') return
    const block = result === 'block'
    const dir = (hand === 'l' ? 1 : -1) * (mine ? 1 : -1)
    const power = s?.power ?? .5
    const effect = {
      start:performance.now(), mine, block, dir, power,
      force:block ? .45 : clamp(.36+power*.72+damage/52,.48,1.3),
      aimX:s?.aimX || 0, aimY:s?.aimY || 0,
      povX:this.me.pose.x, povY:this.me.pose.y
    }
    // Freeze the spark at the measured point of contact. The next pose
    // can move the boxer without dragging the impact around the ring.
    if (mine && victim.rig && this.width) {
      const scale = fit(this.width)
      const dx = -victim.rig[0]*106*scale
      const dy = (86+victim.rig[1]*106)*scale+(1-scale)*218-110
      const tilt = -(this.me.rig?.[2] || 0)
      effect.x = this.width/2 + this.sway + dx*cos(tilt) - dy*sin(tilt)
      effect.y = 110 + this.dip + dx*sin(tilt) + dy*cos(tilt)
    }
    if (s) s.block = block
    victim.hit = effect
    this.effects.push(effect)
  }

  // Downsample once on load or resize. The overscan leaves room for
  // parallax and impact offsets without sampling outside the source.
  stage(width, x, y) {
    const {ctx,backdrop,background:bg} = this
    if (!bg?.naturalWidth) {
      ctx.fillStyle = '#262449'
      ctx.fillRect(0,0,width,height)
      return
    }
    if (this.stageWidth !== width) {
      this.stageWidth = width
      const scale = max((width+36)/bg.naturalWidth,(height+36)/bg.naturalHeight)
      backdrop.width = round(bg.naturalWidth*scale*this.density)
      backdrop.height = round(bg.naturalHeight*scale*this.density)
      const stage = backdrop.getContext('2d', {alpha:false})
      stage.imageSmoothingEnabled = true
      stage.drawImage(bg,0,0,backdrop.width,backdrop.height)
    }
    const w = backdrop.width/this.density, h = backdrop.height/this.density
    // Align only the overscanned background to whole canvas pixels.
    // This avoids filtering a full screen of pixels for every small sway.
    const d = this.density
    ctx.drawImage(backdrop,round(((width-w)/2+x)*d)/d,round(((height-h)/2+y)*d)/d,w,h)
  }

  begin(now) {
    this.aspect ??= (this.canvas.clientWidth||640)/(this.canvas.clientHeight||360)
    if (this.aspect !== this.drawnAspect) this.resize(this.aspect)
    const dt = this.lastTime == null ? 17 : max(0, now-this.lastTime)
    this.lastTime = now
    return dt
  }

  drawMirror(now,rig,guarded=false) {
    const dt = this.begin(now)
    this.mirror.target = {guard:Number(guarded)}
    updateRig(this.mirror,rig?.length === 16 ? rig : restingRig,dt,true)
    this.stage(this.width,0,0)
    trackedBoxer(this.ctx,this.art,this.mirror,this.width,1)
  }

  draw(now=performance.now()) {
    const dt = this.begin(now)
    const {ctx,width,me,opponent:foe} = this
    animate(me,now,dt,true)
    animate(foe,now,dt,false)
    const clock = now*.001
    const shake = this.reduced || me.rig ? 0 : me.shock*7 + foe.shock*3 + me.guardHit*2
    const center = width/2
    const x = sin(now*.091)*shake, y = cos(now*.123)*shake
    const sway = this.sway = me.rig ? -me.rig[0]*76 : -me.pose.x*31*slip(width) + sin(clock*2.5)*1.7
    const dip = this.dip = me.rig ? -me.rig[1]*51 + me.ko*89 : -me.pose.y*29 + sin(clock*3.7)*1.4 + me.shock*6 + me.ko*89
    this.stage(width,clamp(sway*.24+x,-17,17),clamp(dip*.25+y-me.ko*20,-17,17))
    if (!this.lite && !this.reduced) rush(ctx,width,max(me.shot?.reach||0, foe.shot?.reach||0))
    ctx.save()
    ctx.translate(x+sway,y+dip)
    if (me.rig) {
      ctx.translate(center,110)
      ctx.rotate(-me.rig[2])
      ctx.translate(-center,-110)
    }
    if (foe.rig) trackedBoxer(ctx,this.art,foe,width,-1)
    else opponent(ctx,this.art,foe,me,clock,center,width)
    ctx.restore()
    ctx.save()
    ctx.translate(x,y)
    if (me.rig) trackedGloves(ctx,this.art,me,width)
    else gloves(ctx,this.art,me,foe,clock,center,width)
    ctx.restore()

    while (this.effects.length && now-this.effects[0].start >= 405) this.effects.shift()
    for (const effect of this.effects) burst(ctx,effect,now-effect.start,width,this.lite)
    if (me.shock && this.vignette) {
      ctx.globalAlpha = min(1,me.shock)
      ctx.fillStyle = this.vignette
      ctx.fillRect(0,0,width,height)
      ctx.globalAlpha = 1
    }
  }
}
