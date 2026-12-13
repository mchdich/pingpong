import { sprites } from './sprites.js'

const { sin, cos, PI, round, min, max, hypot } = Math
const clamp = (x, lo=0, hi=1) => min(hi, max(lo, x))
const mix = (a, b, t) => a + (b-a) * t
const smooth = t => t*t*(3-2*t)
const neutral = { x:0, y:0, lx:.25, ly:.45, rx:.75, ry:.45, guard:0 }
const axes = Object.keys(neutral)
const sides = [-1, 1]
const height = 260
const fit = width => clamp(width/220, .77, 1)
const slip = width => clamp(width/233, .57, 1)
const shot = (hand, delay, aimX, aimY) => ({
  hand, delay, aimX, aimY, start: performance.now(), coil:0, reach:0, time:0
})

function player() {
  return {
    target:neutral, pose:{...neutral}, shot:null, fall:null,
    hit:null, shock:0, guardHit:0, ko:0
  }
}

function animate(f, now, dt, local) {
  const k = 1 - Math.exp(-dt/(local ? 25 : 48))
  for (const axis of axes) {
    const value = f.target[axis] ?? neutral[axis]
    f.pose[axis] += (value - f.pose[axis]) * k
  }
  if (f.target.hp === 0 && f.fall == null) f.fall = now
  f.ko = f.fall == null ? 0 : clamp((now-f.fall-90)/620)
  const s = f.shot
  if (s) {
    // Cock the fist, flash the tell, then accelerate into the server's
    // impact time. Hang briefly at full extension before pulling back.
    const age = max(0, now - s.start)
    const t = s.time = age / s.delay
    const extend = local ? .28 : .47
    s.reach = t <= 1 ? smooth(clamp((t-extend)/(1-extend))) : 1 - smooth(clamp((age-s.delay-32)/147))
    s.coil = smooth(clamp(t/extend*1.42)) * (1 - smooth(clamp((t-extend)/.36)))
    if (age > s.delay + 179) f.shot = null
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
  ctx.save()
  ctx.translate(round(x), round(y))
  ctx.rotate(tilt)
  ctx.scale(sx, sy)
  ctx.drawImage(image.bitmap, -image.x0, -image.y0)
  ctx.restore()
}

function arm(ctx, image, x, y, tx, ty, width, length, trim=0) {
  const dx = tx - x, dy = ty - y
  blit(ctx, image, x, y, Math.atan2(-dx,dy), width, max(.13,(hypot(dx,dy)-trim)/length))
}

function streak(ctx, x, y, dx, dy, half, color) {
  const r = half / max(1, hypot(dx,dy))
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x+dy*r, y-dx*r)
  ctx.lineTo(x+dx, y+dy)
  ctx.lineTo(x-dy*r, y+dx*r)
  ctx.fill()
}

function warning(ctx, x, y, t, side) {
  // A pulsing flare and a high-contrast exclamation signal the wind-up.
  const pulse = sin(t*21)
  ctx.save()
  ctx.translate(round(x),round(y))
  ctx.globalAlpha = clamp((.73-t)*10)
  for (let i=0; i<11; i++) {
    const a = PI*2*i/11 + t*.7
    const r = 37 + pulse*4 + 9*(i%2)
    streak(ctx, cos(a)*18, sin(a)*18, cos(a)*(r-18), sin(a)*(r-18), 5, '#ffcc39')
  }
  ctx.strokeStyle = '#fffbc5'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(0,0,31+pulse*2,0,2*PI)
  ctx.stroke()
  ctx.translate(17*side,round(-40+pulse*2))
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
  for (let i=0; i<31; i++) {
    const a = 2*PI*i/31
    const x = width/2*cos(a), y = height/2*sin(a)
    const inner = 1.16 - amount * (.22 + (i*17 % 23)/75)
    streak(ctx,width/2+x*inner,height/2+y*inner,x*.65,y*.65,1+i%3,'#fff8cd')
  }
  ctx.restore()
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
  ctx.translate(round(center),round((1-scale)*218 + ko*ko*225))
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
    let x = dx*.78 + side*(mix(offset,22,guard)+coil*11+fighter.guardHit*7)
    let y = dy + mix(83+py*93+side*6+sin(clock*6+side)*3,42,guard) - 14*coil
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
    const size = 1 - coil*.1 + reach**2 * 1.54
    arm(ctx,art.forearm,elbowX,elbowY,x,y,side*(1+reach*.23),53,26)
    if (striking && s.time < .73) warning(ctx,x,y,s.time,side)
    blit(ctx, art.blue, x, y, tilt, -side*size, size)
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
    const raised = mix(192+py*115+side*6,149-13*me.guardHit,guard) + 5*sin(clock*4.8+side)
    const lateral = clamp(spread + side*px*width*.54, spread*.58, spread*1.33)
    const origin = mix(lateral,base*38,guard)+me.guardHit*12
    let x = center + side*(origin+coil*12) + sin(clock*3.6)*4 - p.x*9
    let y = raised + coil*6 + shock*28 + me.guardHit*10 + ko*150
    const size = mix(base+coil*.12, .98, reach)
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
    blit(ctx, art.red, x,y,tilt, -side*size,size)
  }
}

function burst(ctx, effect, age, width) {
  const { mine, block, dir, force, aimX, aimY, povX, povY } = effect
  const gold = block ? '#3aeaff' : '#ffd040'
  const core = block ? '#d8ffff' : '#fff8bd'
  const t = clamp(age/405)
  const x = width/2 + (mine ? -(aimX*52*fit(width)+povX*29)*slip(width)-dir*12 : dir*21)
  const y = mine ? 218 - (136-aimY*45)*fit(width) - povY*27 : 114
  ctx.save()
  ctx.translate(round(x),round(y))
  if (age<115) {
    ctx.globalAlpha = 1-age/115
    for (let i=0; i<22; i++) {
      const a = i*PI/11
      const radius = (30 + (i*67)%61) * (.65+force*.32+t)
      streak(ctx,0,0,cos(a)*radius,sin(a)*radius,8, i%3 ? gold : core)
    }
  }
  ctx.globalAlpha = min(1,(1-t)*3)
  for (let i=0; i<34; i++) {
    const a = i*2.4
    const r = 13 + (1-(1-t)**2) * (35+(i*61)%93)
    const dx = cos(a)*r, dy = sin(a)*r*.85 + t*(t*53-26)
    if (i%3) {
      streak(ctx,dx,dy,-cos(a)*17*(1-t),-sin(a)*17*(1-t),i%2?2:1, i%5?gold:core)
    } else {
      ctx.fillStyle = i%2 ? '#ffffff' : core
      const size = round(2+3*(1-t))
      ctx.fillRect(round(dx),round(dy),size,size)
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
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)')
    this.reset()
  }

  reset() {
    this.me = player()
    this.opponent = player()
    this.effects = []
    this.lastTime = null
  }

  state(me, opponent) {
    this.me.target = me
    this.opponent.target = opponent
  }

  punch(mine, hand, delayMs, aimX=0, aimY=0) {
    const attacker = mine ? this.me : this.opponent
    attacker.shot = shot(hand,delayMs,aimX,aimY)
  }

  impact(mine, hand, result, damage) {
    const victim = mine ? this.opponent : this.me
    const s = (mine ? this.me : this.opponent).shot
    if (result === 'dodge') return
    const block = result === 'block'
    const dir = (hand === 'l' ? 1 : -1) * (mine ? 1 : -1)
    const effect = {
      start:performance.now(), mine, block, dir, force:block ? .45 : clamp(damage/12,.58,1.3),
      aimX:s?.aimX || 0, aimY:s?.aimY || 0,
      povX:this.me.pose.x, povY:this.me.pose.y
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
      backdrop.width = round(bg.naturalWidth*scale)
      backdrop.height = round(bg.naturalHeight*scale)
      const stage = backdrop.getContext('2d', {alpha:false})
      stage.imageSmoothingEnabled = false
      stage.drawImage(bg,0,0,backdrop.width,backdrop.height)
    }
    ctx.drawImage(backdrop,round((width-backdrop.width)/2+x),round((height-backdrop.height)/2+y))
  }

  draw(now=performance.now()) {
    const {ctx,canvas,me,opponent:foe} = this
    const width = clamp(round(height * (canvas.clientWidth||640)/(canvas.clientHeight||360)),80,1400)
    if (canvas.width !== width || canvas.height !== height || !this.vignette) {
      canvas.width = width
      canvas.height = height
      ctx.imageSmoothingEnabled = false
      const shade = ctx.createRadialGradient(width/2,120,43,width/2,120,max(width*.57,185))
      shade.addColorStop(0,'#ec173600')
      shade.addColorStop(1,'#fb0037e0')
      this.vignette = shade
    }
    const dt = this.lastTime == null ? 17 : max(0, now - this.lastTime)
    this.lastTime = now
    animate(me,now,dt,true)
    animate(foe,now,dt,false)
    const clock = now*.001
    const shake = this.reduced.matches ? 0 : me.shock*7 + foe.shock*3 + me.guardHit*2
    const center = width/2
    const x = round(sin(now*.091)*shake)
    const y = round(cos(now*.123)*shake)
    const sway = -me.pose.x*31*slip(width) + sin(clock*2.5)*1.7
    const dip = -me.pose.y*29 + sin(clock*3.7)*1.4 + me.shock*6 + me.ko*89
    this.stage(width,sway*.24+x,dip*.25+y-me.ko*20)
    if (!this.reduced.matches) rush(ctx,width,max(me.shot?.reach||0, foe.shot?.reach||0))
    ctx.save()
    ctx.translate(x+round(sway),y+round(dip))
    opponent(ctx,this.art,foe,me,clock,center,width)
    ctx.restore()
    ctx.save()
    ctx.translate(x,y)
    gloves(ctx,this.art,me,foe,clock,center,width)
    ctx.restore()

    while (this.effects.length && now-this.effects[0].start >= 405) this.effects.shift()
    for (const effect of this.effects) burst(ctx,effect,now-effect.start,width)
    if (me.shock && this.vignette) {
      ctx.globalAlpha = min(1,me.shock)
      ctx.fillStyle = this.vignette
      ctx.fillRect(0,0,width,height)
      ctx.globalAlpha = 1
    }
  }
}
