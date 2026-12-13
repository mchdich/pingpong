import { packPose, unpackPose } from '../web/pose.js'
import { once } from 'node:events'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { createGame } from '../server/game.js'

async function setup(t, options) {
  const server = createGame(options).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const base = 'http://' + host
  const clients = []
  t.after(async () => {
    for (const socket of clients) socket.terminate()
    await new Promise(resolve => server.close(resolve))
  })

  async function connect() {
    const socket = new WebSocket('ws://' + host + '/play', { origin: base })
    clients.push(socket)
    const messages = []
    socket.on('message', (bytes, binary) => messages.push(binary ? { type: 'rig', value: unpackPose(bytes) } : JSON.parse(bytes.toString())))
    await once(socket, 'open')
    return {
      socket,
      send(type, fields) { socket.send(JSON.stringify({ type, ...fields })) },
      async next(type, match = () => true) {
        const signal = AbortSignal.timeout(3000)
        for (;;) {
          const i = messages.findIndex(m => m.type === type && match(m))
          if (i !== -1) return messages.splice(0, i + 1).at(-1)
          await once(socket, 'message', { signal })
        }
      },
    }
  }

  const a = await connect()
  a.send('join', { mode: 'create' })
  const { code, present } = await a.next('waiting')
  assert.match(code, /^[A-Z2-9]{8}$/)
  assert.deepEqual(present, [true, false])
  const b = await connect()
  b.send('join', { mode: 'join', code: code.toLowerCase() })
  assert.deepEqual((await a.next('waiting')).present, [true, true])
  assert.equal((await b.next('waiting')).you, 1)
  return { base, connect, code, a, b }
}

test('a private room has two seats, resets readiness, and survives a host refresh', async t => {
  const { code, connect, a, b } = await setup(t)
  a.send('ready', { ready: true })
  assert.deepEqual((await b.next('waiting')).ready, [true, false])
  a.send('ready', { ready: false })
  assert.deepEqual((await b.next('waiting')).ready, [false, false])
  const c = await connect()
  c.send('join', { mode: 'join', code })
  assert.match((await c.next('error')).message, /two players/)
  a.socket.close()
  assert.deepEqual((await b.next('waiting')).present, [false, true])
  c.send('join', { mode: 'join', code })
  assert.equal((await c.next('waiting')).you, 0)
  b.send('ready', { ready: true })
  c.send('ready', { ready: true })
  assert.equal((await b.next('start')).you, 1)
  assert.equal((await c.next('start')).you, 0)
  b.send('leave')
  const result = await c.next('end')
  assert.equal(result.winner, 0)
  assert.equal(result.reason, 'left')
  b.send('join', { mode: 'join', code })
  const fresh = await c.next('waiting', m => !m.ready.some(Boolean))
  assert.deepEqual(fresh.present, [true, true])
})

test('the old link recreates an empty ring and does not reserve capacity forever', async t => {
  const { a, b, code, connect } = await setup(t, { roomCap: 1 })
  const c = await connect()
  c.send('join', { mode: 'create' })
  assert.match((await c.next('error')).message, /busy/)
  a.send('leave')
  await b.next('waiting')
  b.send('leave')
  b.send('ping', { t: 10 })
  assert.equal((await b.next('pong')).t, 10)
  c.send('join', { mode: 'join', code })
  const lobby = await c.next('waiting')
  assert.equal(lobby.code, code)
  assert.deepEqual(lobby.present, [true, false])
})

test('two real sockets agree on strikes, HP, final score and rematch', async t => {
  const { a, b } = await setup(t, { countdown: 180, duration: 980 })
  a.send('ready', { ready: true })
  b.send('ready', { ready: true })
  await a.next('start')
  b.send('punch', { hand: 'l' }) // Too early.
  b.socket.send('bad json')
  b.send('pose', { x: -8, y: -1, guard: 0, lx: 0, ly: 1, rx: 0, ry: 1, hp: 200 })
  const frame = await a.next('state', m => m.phase === 'fight')
  assert.equal(frame.players[1].x, -1)
  assert.equal(frame.players[1].hp, 100)
  assert.equal(frame.players[1].thrown, 0)
  b.send('punch', { hand: 'r', by: 0, delay: 0, damage: 999 })
  assert.deepEqual(await a.next('punch'), {
    type: 'punch', by: 1, hand: 'r', delay: 325, kind: 'straight', power: .5, counter: false,
  })
  const impact = await a.next('impact')
  assert.deepEqual(impact, await b.next('impact'))
  assert.equal(impact.damage, 14)
  assert.equal(impact.zone, 'head')
  assert.ok(impact.direction[2] < 0)
  assert.ok(impact.point[2] < 0)
  const end = await b.next('end')
  assert.deepEqual(end, await a.next('end'))
  assert.equal(end.winner, 1)
  assert.equal(end.reason, 'time')
  assert.equal(end.players[0].hp, 86)
  a.send('rematch')
  assert.equal((await b.next('rematch')).by, 0)
  b.send('rematch')
  await a.next('start')
  const restart = await a.next('state', m => m.phase === 'countdown' && m.players[0].hp === 100)
  assert.equal(restart.players[1].thrown, 0)
})

test('after the final bell, a departure cancels any pending rematch', async t => {
  const { a, b } = await setup(t, { countdown: 0, duration: 60 })
  a.send('ready', { ready: true })
  b.send('ready', { ready: true })
  await a.next('end')
  a.send('rematch')
  await b.next('rematch')
  b.socket.close()
  await a.next('left')
  a.send('ready', { ready: false })
  const lobby = await a.next('waiting', m => !m.present[1])
  assert.deepEqual(lobby.ready, [false, false])
})

test('HTTP serves only site files, revalidates assets and supports the camera runtime', async t => {
  const { base } = await setup(t)
  const health = await fetch(base + '/health').then(r => r.json())
  assert.deepEqual(health, { ok: true, online: 2, matches: 0 })
  const index = await fetch(base + '/?ring=ABCDE')
  assert.equal(index.status, 200)
  assert.match(index.headers.get('Content-Type'), /text\/html/)
  assert.match(await index.text(), /<!doctype html>/i)
  const cached = await fetch(base + '/', { headers: { 'If-None-Match': index.headers.get('etag') } })
  assert.equal(cached.status, 304)
  const wasm = await fetch(base + '/tracking/mediapipe/vision_wasm_internal.wasm', { method: 'HEAD' })
  assert.equal(wasm.headers.get('Content-Type'), 'application/wasm')
  assert.equal(wasm.headers.get('Content-Encoding'), 'gzip')
  assert.equal((await fetch(base + '/..%2fserver/game.js')).status, 404)
  assert.equal((await fetch(base + '/.git/config')).status, 404)
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405)
})

test('measured joints immediately reach only the rival, with server-bounded power and tracking expiry', async t => {
  const { a, b } = await setup(t, { countdown: 0 })
  a.send('ready', {ready: true})
  b.send('ready', {ready: true})
  await a.next('start')
  const pose = {
    x: -.2, y: .1, guard: 0, lx: .2, ly: .4, rx: .7, ry: .42,
    rig: [-.088, .11, .081, -.04, .51, -.12, .12, -.31, .78, -.24, .62, .46, .13, 0, .69, .87]
  }
  const packet = packPose(pose)
  assert.equal(packet.byteLength, 46)
  const invalid = new Uint8Array(packet.slice(0))
  invalid.fill(127)
  assert.equal(unpackPose(invalid), null)
  assert.equal(unpackPose(invalid.subarray(1)), null)
  a.socket.send(invalid)
  a.socket.send(packet)
  const received = await b.next('rig')
  assert.deepEqual(received.value, pose)
  a.send('punch', {hand:'r', power:1.2, kind:'hook', camera:true})
  const strike = await b.next('punch')
  assert.equal(strike.power, 1)
  assert.equal(strike.delay, 360)
  assert.equal(strike.kind, 'hook')
  const through = { ...pose, rig: [...pose.rig] }
  through.rig.splice(11, 3, .08, .05, .98)
  a.socket.send(packPose(through))
  assert.deepEqual((await b.next('rig')).value, through)
  const impact = await b.next('impact')
  assert.deepEqual(impact, await a.next('impact'))
  assert.equal(impact.damage, 20)
  assert.equal(impact.kind, 'hook')
  assert.equal(impact.zone, 'head')
  assert.ok(impact.point[2] < 0)
  assert.ok(impact.direction[0] < 0)
  const expired = await b.next('state', msg => !msg.players[0].camera)
  a.send('punch', { hand:'l', power:1, camera:true })
  // A pong on the same connection confirms the referee processed the strike.
  a.send('ping', { t: 123 })
  await a.next('pong', msg => msg.t === 123)
  const after = await a.next('state')
  assert.equal(after.players[0].thrown, expired.players[0].thrown)
  assert.equal(after.players[1].hp, expired.players[1].hp)
  a.send('punch', { hand:'l', camera:false })
  assert.equal((await b.next('punch')).delay, 285)
})
