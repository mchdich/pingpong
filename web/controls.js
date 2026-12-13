import { Camera } from './tracking/camera.js'

const neutral = { x: 0, y: 0, guard: 0, lx: .25, ly: .45, rx: .75, ry: .45 }
const keyMap = new Map([
  ['KeyA', 'left'], ['ArrowLeft', 'left'], ['KeyD', 'right'], ['ArrowRight', 'right'],
  ['KeyS', 'duck'], ['ArrowDown', 'duck'], ['Space', 'guard'],
  ['KeyJ', 'l'], ['KeyK', 'r'], ['KeyU', 'l'], ['KeyI', 'r'], ['KeyN', 'l'], ['KeyM', 'r']
])
const $ = id => document.getElementById(id)
const video = document.querySelector('video')
const overlay = $('landmarks')
const ctx = overlay.getContext('2d')

function landmarks(points) {
  if (!video.videoWidth) return
  const target = Math.min(320, video.videoWidth)
  const scaledHeight = Math.round(video.videoHeight / video.videoWidth * target)
  if (overlay.width !== target || overlay.height !== scaledHeight) {
    overlay.width = target
    overlay.height = scaledHeight
  }
  const { width, height } = overlay
  ctx.clearRect(0, 0, width, height)
  if (!points.length) return
  const seen = i => points[i]?.visibility > .4
  const x = i => Math.round(points[i].x * width)
  const y = i => Math.round(points[i].y * height)
  ctx.lineWidth = width * .007
  for (let arm = 0; arm < 2; ++arm) {
    ctx.strokeStyle = ctx.fillStyle = arm ? '#81e5ff' : '#ffd552'
    const joints = [11 + arm, 13 + arm, 15 + arm, 19 + arm]
    for (let j = 0; j < joints.length; j++) {
      const i = joints[j]
      if (!seen(i)) continue
      if (j && seen(joints[j - 1])) {
        ctx.beginPath()
        ctx.moveTo(x(joints[j - 1]), y(joints[j - 1]))
        ctx.lineTo(x(i), y(i))
        ctx.stroke()
      }
      const r = width * (j === 2 ? .015 : .008)
      ctx.fillRect(x(i) - r, y(i) - r, 2 * r, 2 * r)
    }
  }
  if (seen(0)) {
    ctx.strokeStyle = '#82ffc3'
    ctx.beginPath()
    ctx.arc(x(0), y(0), .017 * width, 0, 2 * Math.PI)
    ctx.stroke()
  }
}

export class Controls {
  pose = neutral
  mode = null
  status = null
  keys = new Set()
  message = ''
  lastShot = 0

  constructor(onMove, onPunch, onChange) {
    this.onMove = onMove
    this.onChange = onChange
    this.strike = (hand, power = .5, kind = 'straight') => {
      this.lastShot = performance.now() + 700
      if (this.mode === 'cam') {
        $('tracking').textContent = ({hook:'Hook ',uppercut:'Uppercut '}[kind] || (hand === 'l' ? 'Jab ' : 'Cross ')) + Math.round(power * 100) + '%'
      }
      onPunch(hand, power, kind)
    }
    let painted = 0
    this.camera = new Camera(video, {
      onLandmarks: points => {
        const now = performance.now()
        if (points.length && now - painted < (this.camera.lite ? 74 : 30)) return
        painted = now
        landmarks(points)
      },
      onPose: pose => {
        this.update(pose)
        if (this.status !== 'ready' || performance.now() < this.lastShot) return
        const move = pose.y >= .52 ? 'Duck' : Math.abs(pose.x) >= .56 ? 'Slip' : pose.guard >= .62 ? 'Guard' : 'Tracking'
        if ($('tracking').textContent !== move) $('tracking').textContent = move
      },
      onPunch: this.strike,
      onStatus: (code, message) => {
        this.status = code
        this.message = message
        $('preview').hidden = !video.srcObject || code === 'error'
        $('tracking').textContent = ({ searching:'Step into view', lost:'Out of view', ready:'Tracking',
          loading:'Loading', calibrating:'Hold still' })[code] || ''
        $('calibrate').disabled = code === 'loading'
        this.onChange()
      }
    })
    $('calibrate').onclick = () => this.recenter()
    window.addEventListener('keydown', e => this.key(e, true))
    window.addEventListener('keyup', e => this.key(e, false))
    window.addEventListener('blur', () => {
      this.keys.clear()
      if (this.mode === 'keys') this.update(neutral)
    })
  }

  recenter() {
    if (this.mode === 'cam' && video.srcObject && this.status !== 'loading') this.camera.calibrate()
  }

  choose(mode) {
    this.camera.stop()
    this.mode = mode
    this.keys.clear()
    this.status = mode === 'keys' ? 'ready' : null
    this.message = ''
    this.update(neutral)
    $('preview').hidden = true
    if (mode === 'cam') this.camera.start()
    else this.onChange()
  }

  get instructions() {
    return this.mode === 'keys'
      ? 'J/K straight  ·  U/I hook  ·  N/M uppercut  ·  Shift + J/K body  ·  A/D slip  ·  S duck  ·  Space guard'
      : 'Faster punches hit harder. Fists up to block. Lean or duck to dodge.'
  }

  update(pose) {
    this.pose = pose
    this.onMove(pose)
  }

  key(e, down) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return
    if (this.mode === 'cam' && down && !e.repeat && e.code === 'KeyC') this.recenter()
    if (this.mode !== 'keys') return
    const key = keyMap.get(e.code)
    if (!key) return
    e.preventDefault()
    if (e.repeat) return
    if (key === 'l' || key === 'r') {
      if (down) {
        const hook=e.code==='KeyU'||e.code==='KeyI'
        const rise=e.code==='KeyN'||e.code==='KeyM'
        this.strike(key, hook || rise ? .78 : .5, hook ? 'hook' : rise ? 'uppercut' : e.shiftKey ? 'body' : 'straight')
      }
      return
    }
    if (down) this.keys.add(key)
    else this.keys.delete(key)
    const held = action => Number(this.keys.has(action))
    this.update({ ...neutral, x: held('right') - held('left'), y: held('duck'), guard: held('guard') })
  }
}
