import { Solo } from './game/solo.js'
import { duration } from './game/physics.js'
import { Controls } from './controls.js'
import { Fight } from './fight.js'
import { Sound } from './sound.js'
import { packPose, unpackPose } from './pose.js'
import { FrameBudget } from './pacing.js'

const $ = id => document.getElementById(id)
const sound = new Sound()
const budget = new FrameBudget(navigator)
let fight
try {
  fight = new Fight(sound, budget, setLite)
} catch (error) {
  $('graphics').hidden = false
  $('room').hidden = true
  throw error
}
const match = () => fight.phase === 'fight' || fight.phase === 'countdown'
const query = new URL(location.href).searchParams
let code = query.get('ring')
let soloMode = query.get('bot') === '1' && !code
let room, socket, retry, lastPong, disconnects = 0, lastPose = -Infinity
let copiedUntil = 0, toastTimer, blocked = '', leaving = false, rivalLeft = false
const lastKeys = {l:-Infinity, r:-Infinity}
let freshRig = false
let practiceTimer, queued, queuedTimer, canStrike = 0, guardSince = 0, guardLatched = false
const controls = new Controls(onMove, punch, statusChange)
function setLite(value) {
  document.body.classList.toggle('lite', value)
  controls.camera.lite = value || fight.ring.software
  fight.ring.setLite(value, budget.density)
}
setLite(budget.lite)

function notify(message) {
  $('toast').textContent = message
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { $('toast').hidden = true }, 2500)
}

function send(packet) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet))
}

function statusChange() {
  if (controls.status === 'error' && fight.phase) {
    notify('Camera lost. Keyboard controls enabled.')
    controls.choose('keys')
    return
  }
  if (soloMode && !fight.phase && controls.status === 'ready') {
    startSolo()
    return
  }
  if (match()) {
    if (fight.solo) fight.solo.pause(document.hidden || controls.status !== 'ready')
    else if (controls.status !== 'ready') send({ type: 'pose', x: 0, y: 0, guard: 0, lx: .25, ly: .45, rx: .75, ry: .45 })
    $('tips').textContent = controls.status !== 'ready' ? controls.message
      : fight.phase === 'fight' ? '' : controls.instructions
  } else if (!fight.phase) {
    if (room?.ready[room.you] && controls.status !== 'ready') send({ type: 'ready', ready: false })
    updateLobby()
  }
}

function updateLobby() {
  const guest = room && 1 - room.you
  const paired = room?.present[guest]
  const waiting = room?.ready[room.you]
  const selected = controls.status === 'ready'
  const activeCamera = controls.mode === 'cam' && controls.status !== 'error'
  const training=!!(!soloMode && selected && room && !paired && !blocked)
  if (!fight.phase) fight.mirror(!training && activeCamera && controls.status !== 'loading',training)
  const copy = copiedUntil > performance.now()
  $('connection').textContent = soloMode ? 'Fight bot · 60 seconds' : blocked || (!room ? (disconnects ? 'Reconnecting…' : 'Connecting…')
    : paired ? (room.ready[guest] ? 'Friend ready!' : 'Friend connected') : 'Waiting for a friend')
  $('status').className = blocked ? 'error' : paired || soloMode ? 'online' : ''
  $('bot').hidden = !!(soloMode || code && !room || paired || blocked || (activeCamera && !selected))
  $('friends').hidden = !soloMode
  $('invite').hidden = !!(soloMode || paired || blocked)
  $('invite').disabled = !room
  $('invite').querySelector('span').textContent = copy ? 'Link copied!' : 'Copy invite link'
  $('invite').querySelector('use').setAttribute('href', copy ? '#tick' : '#link')
  $('invite').classList.toggle('primary', !selected)
  if (soloMode || paired || blocked) $('manual').hidden = true
  $('camera').hidden = !!blocked || activeCamera || selected
  $('camera').classList.toggle('primary', soloMode || !!paired)
  $('camera').querySelector('span').textContent = controls.status === 'error' ? 'Retry camera' : 'Enable camera'
  $('keyboard').hidden = !!blocked || selected
  $('ready').hidden = soloMode || !!blocked || !selected
  $('ready').disabled = !room
  $('ready').querySelector('span').textContent = waiting ? 'Ready · Undo' : "I'm ready"
  $('ready').classList.toggle('primary', !waiting)
  $('change').hidden = !!blocked || !(activeCamera || selected)
  $('change').textContent = activeCamera && !selected ? 'Cancel camera' : 'Change controls'
  const cameraHint = activeCamera && !waiting ? 'Hold both fists by your cheeks to block and get ready. Faster punches hit harder.' : controls.instructions
  $('guide').textContent = training && activeCamera
    ? 'Aim at the face or ribs. Punch faster for power. Fists by your cheeks to guard. Lean to slip.'
    : selected ? cameraHint : controls.message
  $('guide').hidden = !!blocked || !$('guide').textContent
  $('new').hidden = !blocked
}

$('invite').onclick = async () => {
  if (!room) return
  const link = location.href
  try {
    await navigator.clipboard.writeText(link)
    copiedUntil = performance.now() + 2200
    updateLobby()
    setTimeout(updateLobby, 2250)
  } catch {
    const input = $('manual')
    input.value = link
    input.hidden = false
    input.select()
    if (document.execCommand('copy')) {
      input.hidden = true
      notify('Invite link copied!')
    } else notify('Copy the selected link to invite your friend.')
  }
}
// A bot round has its own clock and never publishes the player's pose.
// Detach the room before starting so a late packet cannot interrupt it.
$('bot').onclick = () => {
  soloMode = true
  clearTimeout(retry)
  if (socket) {
    socket.onmessage = socket.onopen = socket.onclose = null
    socket.close()
    socket = null
  }
  room = null
  if (code) $('friends').href = '/?ring=' + code
  history.replaceState(null, '', '/?bot=1')
  if (controls.status === 'ready') startSolo()
  else updateLobby()
}

function startSolo() {
  const solo = new Solo(receive)
  startRound({ you: 0, duration: solo.duration }, solo)
  fight.pose(controls.pose)
  solo.frame()
  solo.pause(document.hidden || controls.status !== 'ready')
}

document.addEventListener('visibilitychange', () => {
  fight.solo?.pause(document.hidden || controls.status !== 'ready')
})

$('camera').onclick = () => controls.choose('cam')
$('keyboard').onclick = () => controls.choose('keys')
$('change').onclick = () => controls.choose(null)
$('ready').onclick = () => {
  if (room && controls.status === 'ready') {
    guardLatched = true
    send({ type: 'ready', ready: !room.ready[room.you] })
  }
}

// Let players stand back from the laptop and start from their boxing stance.
function checkGuard(guard) {
  const now = performance.now()
  if (guard < .42) guardLatched = false
  if (guardLatched || !room || controls.status !== 'ready' || room.ready[room.you] || guard < .62) {
    if (guardSince) {
      guardSince = 0
      $('ready').style.removeProperty('--held')
    }
    return
  }
  if (!guardSince) guardSince = now
  const progress = Math.min(1, (now - guardSince) / 1500)
  $('ready').style.setProperty('--held', progress)
  if (progress === 1) {
    guardLatched = true
    sound.play('join')
    send({ type: 'ready', ready: true })
  }
}

function onMove(pose) {
  if (!fight.phase) checkGuard(controls.mode === 'cam' ? pose.guard : 0)
  fight.pose(pose)
  if (!soloMode && (controls.mode === 'keys' || pose.rig)) publishPose()
}

function publishPose() {
  freshRig = false
  if (!match() || document.hidden || controls.status !== 'ready') return
  if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 4096) return
  lastPose = performance.now()
  if (controls.pose.rig) {
    socket.send(packPose(controls.pose))
    freshRig = true
  } else send({ type: 'pose', ...controls.pose })
}
// Camera samples publish at capture time. Only the keyboard needs a keepalive.
setInterval(() => {
  if (!soloMode && controls.mode === 'keys' && performance.now() - lastPose > 175) publishPose()
}, 200)

function punch(hand, power = .5, kind = 'straight') {
  if (document.hidden) return
  if (fight.spar) {
    fight.spar.punch(hand,power,kind)
    return
  }
  if (!fight.phase && controls.mode === 'cam' && controls.status === 'ready') {
    fight.ring.punch(false,hand,300,power,kind)
    const name = {hook:'Hook',uppercut:'Uppercut'}[kind] || (hand === 'l' ? 'Jab' : 'Cross')
    $('practice').textContent = name + ' ' + Math.round(power * 100) + '%'
    sound.play('swing')
    clearTimeout(practiceTimer)
    practiceTimer = setTimeout(() => { $('practice').textContent = 'Warm up' }, 850)
  }
  if (fight.phase !== 'fight') return
  // Buffer fast key taps. Camera strikes go straight to the server so
  // feedback follows the observed punch, even on a high-latency link.
  const now=performance.now()
  const wait = controls.mode === 'keys' ? Math.max(canStrike,lastKeys[hand]+399) - now : 0
  if (wait > 0) {
    if (wait > 165 || queued) return
    queued = { hand, power, kind }
    queuedTimer = setTimeout(() => {
      const buffered = queued
      queued = null
      punch(buffered.hand, buffered.power, buffered.kind)
    }, Math.ceil(wait) + 2)
    return
  }
  if (controls.mode==='keys') {
    if (fight.players[fight.you].stamina < (hand==='l'?13:20)) return
    lastKeys[hand]=now
    canStrike=now+217
    if (!fight.solo) {
      fight.ring.punch(true,hand,duration(hand,kind),power,kind)
      sound.play('swing',hand==='l'?-.6:.6,power,kind)
    }
  }
  if (fight.solo) return fight.solo.punch(hand, power, kind)
  const camera=controls.mode==='cam'
  if (camera && !freshRig) return
  send({ type: 'punch', hand, kind, camera, power: Math.round(power * 100) / 100 })
}

function backToRoom() {
  fight.wins.fill(0)
  controls.camera.resting = false
  clearTimeout(queuedTimer)
  queued = null
  canStrike = 0
  fight.stop()
  $('lobby').hidden = false
  updateLobby()
}

function left() {
  rivalLeft = true
  $('again').disabled = false
  $('again').textContent = 'Back to room'
}

function startRound(msg, solo = null) {
  controls.camera.resting = false
  $('lobby').hidden = $('toast').hidden = true
  document.activeElement?.blur()
  rivalLeft = false
  guardLatched = true
  guardSince = 0
  $('ready').style.removeProperty('--held')
  clearTimeout(queuedTimer)
  queued = null
  canStrike = 0
  lastKeys.l = lastKeys.r = -Infinity
  fight.start(msg, controls.instructions, solo)
}

function receive(msg) {
  switch (msg.type) {
    case 'waiting': {
      const wasHere = room?.present[1 - room.you]
      room = msg
      code = msg.code
      if (location.search !== '?ring=' + code) history.replaceState(null, '', '/?ring=' + code)
      if (msg.present[1 - msg.you] && !wasHere) sound.play('join')
      if (fight.phase) backToRoom()
      else updateLobby()
      break
    }
    case 'start':
      startRound(msg)
      publishPose()
      break
    case 'state':
      fight.state(msg)
      if (controls.status !== 'ready' && match() && $('tips').textContent !== controls.message) $('tips').textContent = controls.message
      break
    case 'punch':
      fight.punch(msg, !fight.solo && msg.by === fight.you && controls.mode === 'keys')
      break
    case 'impact': fight.impact(msg); break
    case 'end':
      controls.camera.resting = true
      fight.end(msg)
      if (msg.reason === 'left') left()
      break
    case 'rematch':
      if (msg.by === fight.you) {
        $('again').disabled = true
        $('again').textContent = 'Waiting for friend'
      } else $('again').textContent = 'Accept rematch'
      break
    case 'left': left(); break
    case 'error':
      blocked = msg.message
      controls.choose(null)
      backToRoom()
      break
    case 'pong': lastPong = performance.now(); break
  }
}

function connect() {
  const ws = socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play')
  ws.onopen = () => {
    lastPong = performance.now()
    disconnects = 0
    send({ type: 'join', mode: code ? 'join' : 'create', code })
  }
  ws.binaryType = 'arraybuffer'
  ws.onmessage = event => {
    if (event.data instanceof ArrayBuffer) {
      const pose = unpackPose(event.data)
      if (pose) fight.receivePose(pose.rig)
    } else receive(JSON.parse(event.data))
  }
  ws.onclose = () => {
    if (leaving || blocked) return
    room = null
    ++disconnects
    backToRoom()
    retry = setTimeout(connect, Math.min(550 * 2 ** disconnects, 5000))
  }
}

setInterval(() => {
  if (socket?.readyState !== WebSocket.OPEN) return
  const t = performance.now()
  if (t - lastPong > 18000) socket.close()
  else send({ type: 'ping', t })
}, 5000)
window.addEventListener('pagehide', () => {
  leaving = true
  clearTimeout(retry)
  socket?.close()
  controls.camera.stop()
})
window.addEventListener('pageshow', e => { if (e.persisted) location.reload() })

$('again').onclick = () => {
  if (soloMode) return startSolo()
  if (rivalLeft) send({ type: 'ready', ready: false })
  else send({ type: 'rematch' })
}
let leavingUntil = 0
$('exit').onclick = $('leave').onclick = () => {
  if (match() && performance.now() >= leavingUntil) {
    leavingUntil = performance.now() + 2300
    $('leave').textContent = 'Leave now?'
    setTimeout(() => { $('leave').textContent = 'Leave ring' }, 2300)
    return
  }
  location.replace(soloMode ? $('friends').href : '/')
}

let muted = false
document.addEventListener('click', e => {
  sound.unlock()
  if (e.target.closest('button:not(#audio)')) sound.play('click')
}, true)
function icon(id, symbol, title) {
  $(id).querySelector('use').setAttribute('href', '#' + symbol)
  $(id).title = title
  $(id).setAttribute('aria-label', title)
}
$('audio').onclick = () => {
  muted = !muted
  sound.mute(muted)
  icon('audio', muted ? 'silent' : 'volume', muted ? 'Unmute' : 'Mute')
  sound.play('click')
}
$('full').hidden = !document.fullscreenEnabled
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch { notify('Fullscreen unavailable in this window.') }
}
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) icon('full', 'shrink', 'Exit fullscreen')
  else icon('full', 'expand', 'Fullscreen')
})
updateLobby()
if (!soloMode) connect()
