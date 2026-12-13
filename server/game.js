import { randomInt } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import { unpackPose } from '../web/pose.js'
import { Bout } from './bout.js'
import { serve } from './static.js'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('')

function send(client, packet) {
  if (client?.readyState !== WebSocket.OPEN) return
  // Drop stale animation samples before they can build up behind a slow link.
  if (client.bufferedAmount > 256 * 1024) return client.terminate()
  if (packet.type === 'state' && client.bufferedAmount > 8192) return
  client.send(JSON.stringify(packet))
}

function broadcast(room, packet) {
  for (const client of room.clients) send(client, packet)
}

function waiting(room) {
  const present = room.clients.map(Boolean)
  room.clients.forEach((client, you) => {
    send(client, { type: 'waiting', code: room.code, you, present, ready: room.ready })
  })
}

function leave(client, rooms) {
  const { room, index } = client
  if (!room) return
  client.room = null
  room.clients[index] = null
  room.ready.fill(false)
  if (!room.clients[1 - index]) {
    rooms.delete(room.code)
    return
  }
  if (room.bout) {
    if (room.bout.over) broadcast(room, { type: 'left' })
    else room.bout.finish(1 - index, 'left', performance.now())
    room.bout = null
  } else {
    waiting(room)
  }
}

function join(client, data, rooms, cap) {
  let code
  if (data.mode === 'create') {
    do code = newCode()
    while (rooms.has(code))
  } else if (data.mode === 'join' && typeof data.code === 'string') {
    code = data.code.trim().toUpperCase()
  }
  if (!code || !/^(?:[A-Z0-9]{5}|[A-Z0-9]{8})$/.test(code)) {
    return send(client, { type: 'error', message: 'This invite link is invalid.' })
  }
  if (client.room?.code === code) return
  let room = rooms.get(code)
  if (room?.clients.every(Boolean)) {
    return send(client, { type: 'error', message: 'This ring already has two players.' })
  }
  leave(client, rooms)
  if (!room) {
    if (rooms.size >= cap) return send(client, { type: 'error', message: 'All rings are busy. Try again soon.' })
    room = { code, clients: [null, null], ready: [false, false], bout: null }
    rooms.set(code, room)
  }
  client.room = room
  client.index = room.clients.indexOf(null)
  room.clients[client.index] = client
  waiting(room)
}

function start(room, now, timings) {
  room.ready.fill(false)
  room.bout = new Bout(now, packet => broadcast(room, packet), timings)
  room.clients.forEach((client, you) => send(client, { type: 'start', you, ...timings }))
  broadcast(room, room.bout.snapshot(now))
  room.nextFrame = now + 50
}

function sameOrigin({ origin, req }) {
  if (!origin) return true
  try {
    const url = new URL(origin)
    return ['https:', 'http:'].includes(url.protocol) && url.host === req.headers.host
  } catch {
    return false
  }
}

export function createGame({ countdown = 3000, duration = 60000, roomCap = Number(process.env.ROOM_CAP) || 200 } = {}) {
  const rooms = new Map()
  const timings = { countdown, duration }
  const health = () => ({
    ok: true, online: sockets.clients.size,
    matches: [...rooms.values()].filter(room => room.bout && !room.bout.over).length,
  })
  const server = createServer((req, res) => serve(req, res, health))
  const sockets = new WebSocketServer({
    server, path: '/play', maxPayload: 2048, perMessageDeflate: false, verifyClient: sameOrigin,
  })

  sockets.on('connection', client => {
    if (sockets.clients.size > roomCap * 2 + 16) return client.close(1013, 'All rings are busy')
    let tokens = 120, last = performance.now()
    client.alive = true
    client.on('pong', () => { client.alive = true })
    client.on('error', () => client.terminate())
    client.on('close', () => leave(client, rooms))
    client.on('message', (bytes, binary) => {
      const now = performance.now()
      tokens = Math.min(120, tokens + (now - last) * .075) - 1
      last = now
      if (tokens < 0) return client.close(1008, 'Invalid input rate')
      if (binary) {
        const { room, index } = client
        if (!room?.bout || room.bout.over) return
        const pose = unpackPose(bytes)
        if (!pose) return
        room.bout.tick(now)
        if (room.bout.over) return
        // Send the measured position ahead of any contact it generates.
        // Skip stale motion on a slow link, never a scoring event.
        const peer = room.clients[1 - index]
        if (peer?.readyState === WebSocket.OPEN && peer.bufferedAmount < 4096) peer.send(bytes)
        room.bout.pose(index, pose, now, true)
        return
      }
      let data
      try { data = JSON.parse(bytes.toString()) } catch { return }
      if (!data || typeof data.type !== 'string') return
      if (data.type === 'ping' && Number.isFinite(data.t)) return send(client, { type: 'pong', t: data.t })
      if (data.type === 'leave') return leave(client, rooms)
      if (data.type === 'join') {
        tokens -= 14
        return join(client, data, rooms, roomCap)
      }
      const { room, index } = client
      if (!room) return
      const { bout } = room
      if (!bout || bout.over) {
        if (!bout && data.type === 'ready' && typeof data.ready === 'boolean') {
          room.ready[index] = data.ready
          waiting(room)
        } else if (bout?.over && data.type === 'rematch' && !room.ready[index]) {
          room.ready[index] = true
          broadcast(room, { type: 'rematch', by: index })
        } else return
        if (room.ready.every(Boolean)) start(room, now, timings)
        return
      }
      // Resolve overdue hits before accepting new movement. Clients send no timestamps or damage.
      bout.tick(now)
      if (bout.over) return
      if (data.type === 'pose') bout.pose(index, data, now)
      if (data.type === 'punch') {
        bout.punch(index, data.hand, now, data.power, data.kind, data.camera === true)
      }
    })
  })

  const simulation = setInterval(() => {
    const now = performance.now()
    for (const room of rooms.values()) {
      const { bout } = room
      if (!bout || bout.over) continue
      bout.tick(now)
      if (!bout.over && now >= room.nextFrame) {
        broadcast(room, bout.snapshot(now))
        room.nextFrame = Math.max(now + 1, room.nextFrame + 50)
      }
    }
  }, 10)
  const heartbeat = setInterval(() => {
    for (const client of sockets.clients) {
      if (!client.alive) client.terminate()
      else {
        client.alive = false
        client.ping()
      }
    }
  }, 15000)
  server.once('close', () => {
    clearInterval(simulation)
    clearInterval(heartbeat)
    sockets.close()
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8080
  createGame().listen(port, '0.0.0.0', () => console.log('Boxing server listening on port', port))
}
