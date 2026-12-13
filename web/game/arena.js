import * as T from './three.js'
import { mergeGeometries } from './merge.js'
import { RoundedBoxGeometry } from './rounded.js'

const { PI, sin, cos } = Math
const tau = 2 * PI
const color = n => new T.Color(n)
const red = 0xff153d, blue = 0x009fff
const side = x => x < 0 ? red : blue

function texture(w, h, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d'), w, h)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

const mark = 'M-63 -7L-36 -36H70L51 -15H-25L-31 -8H32L48 8L21 36H-73L-53 15H11L18 8H-47Z M-67 -36H-43L-62 -15H-87Z M-103 -36H-73L-81 -28H-111Z M49 15H73L54 36H30Z M73 28H99L92 36H66Z'
function logo(g, x, y, size) {
  g.save()
  g.translate(x, y)
  g.scale(size / 110, size / 110)
  g.transform(1, 0, -.22, 1, 0, 0)
  g.fill(new Path2D(mark))
  g.restore()
}

function matMap(random, size = 1024) {
  const map = texture(size, size, g => {
    const w = 1024
    g.scale(size/w, size/w)
    g.translate(512, 512)
    const light = g.createRadialGradient(0, 0, 88, 0, 0, 590)
    light.addColorStop(0, '#172138')
    light.addColorStop(.68, '#091323')
    light.addColorStop(1, '#0a1428')
    g.fillStyle = light
    g.fillRect(-512, -512, w, w)
    // Screen prints and stitching under the canvas weave.
    g.strokeStyle = '#a6bbd877'
    g.lineWidth = 2
    g.strokeRect(-455, -455, 910, 910)
    g.strokeRect(-445, -445, 890, 890)
    for (let i = 0; i < 4; i++) {
      g.strokeStyle = '#8aa5cb66'
      g.lineWidth = 6
      g.beginPath()
      g.arc(0, 0, 243, .13, PI / 2 - .13)
      g.stroke()
      g.lineWidth = 1
      g.beginPath()
      g.arc(0, 0, 233, .09, PI / 2 - .09)
      g.stroke()
      g.fillStyle = '#9cb6d380'
      for (let j = -20; j <= 20; j++) g.fillRect(19 * j - 1, -445, 2, j % 5 ? 5 : 11)
      g.rotate(PI / 2)
    }
    g.fillStyle = '#8faad9bd'
    logo(g, 0, -70, 160)
    g.textAlign = 'center'
    g.font = 'italic 1000 93px Arial, sans-serif'
    g.fillText('SUNLINE', 0, 58, 440)
    g.font = 'bold 23px Arial, sans-serif'
    g.fillText('B   O   X   I   N   G', 0, 104)
    // Peaked light pools and the shadows cast by the four ropes.
    for (const s of [-1, 1]) {
      const spill = g.createRadialGradient(s*370, 0, 0, s*370, 0, 350)
      spill.addColorStop(0, s < 0 ? '#ff233840' : '#008fff67')
      spill.addColorStop(1, '#00000000')
      g.fillStyle = spill
      g.fillRect(-512, -512, w, w)
    }
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        g.fillStyle = '#01071424'
        g.fillRect(-431, -424 + j * 18, 862, 7)
      }
      g.rotate(PI / 2)
    }
    for (const s of [-1, 1]) {
      g.save()
      g.translate(227*s, 0)
      g.rotate(.22*s)
      g.scale(.22, 1)
      const reflection = g.createRadialGradient(0, 0, 0, 0, 0, 815)
      reflection.addColorStop(0, '#aacaff38')
      reflection.addColorStop(.66, '#657ecc20')
      reflection.addColorStop(1, '#04082000')
      g.fillStyle = reflection
      g.fillRect(-830, -830, 1660, 1660)
      g.restore()
    }
    // Tile the grain to keep initialization off the GPU readback path.
    const tile = document.createElement('canvas')
    tile.width = tile.height = 128
    const weave = tile.getContext('2d')
    const pixels = weave.createImageData(128, 128)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const bright = random() < .37
      const value = bright ? 255 : 0
      pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = value
      pixels.data[i+3] = random() * (bright ? 6 : 32)
    }
    weave.putImageData(pixels, 0, 0)
    g.fillStyle = g.createPattern(tile, 'repeat')
    g.fillRect(-512, -512, w, w)
  })
  map.anisotropy = 4
  return map
}

function boxingRing(scene, random) {
  const floor = new T.Mesh(new T.PlaneGeometry(7, 7), new T.MeshStandardMaterial({
    map: matMap(random), roughness: .51, metalness: .19, envMapIntensity: .11
  }))
  floor.rotation.x = -PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  const trim = [], decals = []
  const redPad = 0xc20929, bluePad = 0x075acc
  const ink = texture(128, 1024, g => {
    g.fillStyle = '#ffffff'
    logo(g, 64, 105, 63)
    g.translate(18, 932)
    g.rotate(-PI/2)
    g.scale(1.62, 1)
    g.font = 'italic 1000 125px Arial, sans-serif'
    g.fillText('SUNLINE', 0, 90, 452)
  })
  function add(geo, tint) {
    if (geo.index) geo = geo.toNonIndexed()
    const pos = geo.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const rgb = typeof tint === 'function' ? null : color(tint)
    for (let i = 0; i < pos.count; i += 3) {
      const paint = rgb || tint((pos.getX(i) + pos.getX(i+1) + pos.getX(i+2)) / 3)
      for (let j = i; j < i+3; j++) paint.toArray(colors, j*3)
    }
    geo.setAttribute('color', new T.BufferAttribute(colors, 3))
    trim.push(geo)
  }
  add(new T.BoxGeometry(7, .85, 7).translate(0, -.43, 0), 0x081127)
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const yaw = Math.atan2(-x, -z)
    const pad = x < 0 ? redPad : bluePad
    const place = (geo, radius, h) => geo.rotateY(yaw).translate(x*radius, h, z*radius)
    add(place(new T.CylinderGeometry(.083, .083, 1.52, 12), 3.14, .72), 0x151c2e)
    add(place(new RoundedBoxGeometry(.37, 1.39, .35, 3, .088), 2.962, .79), pad)
    for (const y of [.19, 1.39]) {
      add(place(new RoundedBoxGeometry(.376, .034, .358, 1, .016), 2.962, y), 0x11152b)
    }
    decals.push(place(new T.PlaneGeometry(.155, 1.07), 2.837, .79))
  }
  const heights = [.39, .68, .97, 1.26]
  const dark = 0x14182c
  for (let i = 0; i < 4; i++) {
    const yaw = i * PI / 2
    const orient = geo => geo.rotateY(yaw)
    for (const [j, y] of heights.entries()) {
      const curve = new T.QuadraticBezierCurve3(
        new T.Vector3(-3, y, -3), new T.Vector3(0, y-.06, -3), new T.Vector3(3, y, -3)
      )
      const rope = orient(new T.TubeGeometry(curve, 20, .024, 8, false))
      add(rope, x => {
        if (j === 1) return color(dark)
        if (j === 2 || Math.abs(x) < 1.45) return color(0x9caebf)
        return color(x < 0 ? redPad : bluePad)
      })
      for (const x of [-2.73, 2.73]) {
        add(orient(new T.CylinderGeometry(.038, .038, .27, 8).rotateZ(PI/2).translate(x, y, -3)), dark)
      }
    }
    for (const x of [-1.49, 1.49]) {
      add(orient(new T.BoxGeometry(.068, .94, .065).translate(x, .802, -3)), dark)
      for (const y of heights) {
        add(orient(new T.BoxGeometry(.09, .028, .07).translate(x, y-.022, -3)), 0xb4c0ce)
      }
    }
  }
  scene.add(new T.Mesh(mergeGeometries(trim), new T.MeshStandardMaterial({
    vertexColors: true, roughness: .44, metalness: .07, envMapIntensity: .36
  })))
  scene.add(new T.Mesh(mergeGeometries(decals), new T.MeshBasicMaterial({
    map: ink, alphaTest: .4, color: 0xf1f4ff
  })))
}

// Shared indexed mesh for the repeating stadium fixtures. Local X follows a tier,
// with depth measured from the centre of the ring. Panels face the boxers.
function panels() {
  const positions = [], uvs = [], colors = [], indices = []
  function add(angle, radius, y, width, height, tint, offset = 0, u = 0, span = 1, taper = 1, lean = 0) {
    const start = positions.length / 3
    const c = cos(angle), s = sin(angle)
    for (let corner = 0; corner < 4; corner++) {
      const top = corner > 1
      const dir = corner === 0 || corner === 3 ? -1 : 1
      const x = offset + dir * width * .5 * (top ? taper : 1) + (top ? 0 : lean)
      positions.push(radius*s + x*c, y + (top ? .5 : -.5)*height, -radius*c + x*s)
      uvs.push(u + (dir + 1) * .5 * span, top ? 1 : 0)
      tint.toArray(colors, colors.length)
    }
    indices.push(start, start+1, start+2, start, start+2, start+3)
  }
  function build(scene, options = {}) {
    const geometry = new T.BufferGeometry()
    geometry.setIndex(indices)
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
      vertexColors: true, toneMapped: false, ...options
    }))
    scene.add(mesh)
    return mesh
  }
  return { add, build }
}

function spectatorMap(random) {
  return texture(1024, 192, g => {
    const ellipse = (x, y, rx, ry, fill) => {
      g.fillStyle = fill
      g.beginPath()
      g.ellipse(x, y, rx, ry, 0, 0, tau)
      g.fill()
    }
    for (let i = 0; i < 8; i++) {
      g.save()
      g.translate(128*i, 0)
      // Varied shirt cuts, hand positions, hair and rim lighting.
      g.lineCap = 'round'
      g.strokeStyle = '#1b1c28'
      g.lineWidth = 11
      if (i % 3 === 1) {
        g.beginPath()
        g.moveTo(42, 134)
        g.lineTo(19, 70)
        g.lineTo(32, 26)
        g.stroke()
        ellipse(32, 21, 7, 10, '#474955')
      }
      if (i === 3 || i === 5) {
        g.beginPath()
        g.moveTo(87, 128)
        g.lineTo(114, 77)
        g.lineTo(108, 28)
        g.stroke()
        ellipse(108, 26, 7, 10, '#5d6475')
      }
      const shirt = g.createLinearGradient(55, 98, 60, 178)
      shirt.addColorStop(0, '#acafba')
      shirt.addColorStop(.16, i % 3 ? '#393e50' : '#777c90')
      shirt.addColorStop(1, '#080a10')
      ellipse(64, 151, 44 + 14*random(), 56, shirt)
      const x = 60 + random()*10
      ellipse(x, 93, 10, 19, '#282632')
      ellipse(x, 75, 17, 24, '#e2f7ff')
      ellipse(x + 3, 77, 17, 23, '#111321')
      ellipse(x-4, 71, 12, 10, '#393e50')
      ellipse(x-9, 85, 3, 3, '#4d535a')
      if (i !== 2) ellipse(x, 62, 19, 7 + random()*10, '#191b27')
      if (i === 6) ellipse(x-8, 65, 24, 5, '#8a8c95')
      g.restore()
    }
    g.filter = 'blur(3px)'
    g.globalCompositeOperation = 'copy'
    g.drawImage(g.canvas, 0, 0)
  })
}

function cameraLights(scene, points) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const uniforms = { clock: { value: 0 }, height: { value: 800 } }
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms,
    vertexShader: `
      uniform float clock;
      uniform float height;
      varying float fire;
      varying float intensity;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * view;
        float s = fract(position.x * 92.4 + position.y * 371.6);
        float dt = fract(s * 874. + clock * (.052 + s * .09));
        fire = max(0., 1. - 185. * dt);
        intensity = .42 + .64 * s + .33 * sin(s * 388. + clock * (1. + s));
        gl_PointSize = clamp(height * (.095 + .083 * s + 1.22 * fire) / max(1., -view.z), 1.8, 66.);
      }`,
    fragmentShader: `
      varying float fire;
      varying float intensity;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float halo = max(0., 1. - length(p));
        float crossLight = max(0., 1. - 20. * min(abs(p.x), abs(p.y)));
        float flash = (pow(halo, 6.) * 4. + crossLight * halo) * fire;
        gl_FragColor = vec4(.75,.9,1., intensity * pow(halo, 2.2) + flash);
      }`
  })
  const dots = new T.Points(geometry, material)
  const viewport = new T.Vector2()
  dots.onBeforeRender = renderer => { uniforms.height.value = renderer.getDrawingBufferSize(viewport).y }
  scene.add(dots)
  return time => { uniforms.clock.value = time }
}

function stands(scene, random) {
  const seating = panels(), walls = panels(), ribbon = panels(), phones = []
  const dim = color(0x080c18), neutral = color(0x8e9fbd)
  for (const [r0, y0, rows, rise] of [[10.4, -1.0, 5, .245], [15, 1.44, 8, .295], [22, 5.06, 12, .4]]) {
    for (let row = 0; row < rows; row++) {
      const r = r0 + row*.77
      const y = y0 + row*rise
      const count = Math.floor(tau*r/.46)
      for (let i = 0; i < count; i++) {
        const a = (i + random()*.45) * tau / count
        if ((a * 14 / tau) % 1 < .047 || random() < .035) continue
        const tint = neutral.clone().lerp(color(side(sin(a))), .86 * Math.abs(sin(a)))
        tint.multiplyScalar((.06 + random()**4 * .35) * (.8 + .65*cos(a*11)))
        const h = .91 + random()*.27
        const variant = Math.floor(random() * 8)
        seating.add(a, r, y + h * .5, h*.66, h, tint, 0, variant/8, 1/8)
        if (random() < .39) {
          const hand = a + (variant % 2 === 0 ? -.16 : .16) / r
          phones.push((r-.35)*sin(hand), y + h*(.5 + random()*.42), -(r-.35)*cos(hand))
        }
      }
    }
  }
  const sectors = 96
  for (const [r, y] of [[14.5, 1.26], [21.6, 4.67], [31.7, 10.4]]) {
    const w = 2*r*Math.tan(PI / sectors)
    for (let i = 0; i < sectors; i++) {
      const a = i * tau / sectors
      const tint = color(side(sin(a))).lerp(color(0x375786), Math.max(0, 1 - Math.abs(sin(a)) * 3))
      walls.add(a, r, y-.22, w+.005, 1.25, dim)
      walls.add(a, r-.02, y+.245, w, .032, tint)
      walls.add(a, r-.02, y-.28, w, .026, tint.clone().multiplyScalar(.55))
      walls.add(a, r-.02, y-.35, w*.98, .027, neutral.clone().multiplyScalar(.32))
      ribbon.add(a, r-.035, y, w*.999, .34, tint, 0, i%4/4, 1/4)
    }
  }
  for (let i = 0; i < sectors; i++) {
    const a = i * tau / sectors
    const r = 8.9
    const w = 2*r*Math.tan(PI / sectors)
    const tint = color(side(sin(a)))
    walls.add(a, r, -.93, w, .72, dim)
    walls.add(a, r-.02, -.6, w*.98, .039, tint)
    walls.add(a, r-.02, -.68, w*.92, .014, neutral)
  }
  const map = texture(768, 64, g => {
    g.fillStyle = '#ffffff'
    logo(g, 68, 32, 63)
    g.font = 'italic 1000 59px Arial, sans-serif'
    g.fillText('SUNLINE', 141, 54)
    for (let j = 0; j < 12; j++) {
      g.globalAlpha = 1 - j*.074
      const x = 441 + 26*j
      g.beginPath()
      g.moveTo(x, 58); g.lineTo(x+24, 6); g.lineTo(x+42, 6); g.lineTo(x+18, 58)
      g.fill()
    }
  })
  walls.build(scene)
  ribbon.build(scene, { map, alphaTest: .32 })
  seating.build(scene, { map: spectatorMap(random), alphaTest: .4 })
  return cameraLights(scene, phones)
}

function rig(scene) {
  const steel = panels(), lights = panels(), glows = panels(), beams = panels()
  const dark = color(0x071126), metal = color(0x31425c)
  const r = 12.5, y = 4.42
  for (let i = 0; i < 96; i++) {
    const a = i*tau/96, w = 2*r*Math.tan(PI/96)
    for (const offset of [0, .39]) steel.add(a, r, y+.68+offset, w, .075, metal)
    steel.add(a, r, y+.88, .046, .4, metal)
    steel.add(a, r, y+.88, .055, .4, metal, -.21, 0, 1, 1, .42)
    steel.add(a, r, y+.88, .055, .4, metal, .21, 0, 1, 1, -.42)
    lights.add(a, r-.08, y+.6, w*.99, .035, color(side(sin(a))).multiplyScalar(.66))
  }
  const halo = texture(192, 192, g => {
    const gradient = g.createRadialGradient(96, 96, 0, 96, 96, 96)
    for (const [p, a] of [[0,1], [.08,.77], [.22,.38], [.42,.15], [.7,.035], [1,0]]) {
      gradient.addColorStop(p, 'rgba(255,255,255,' + a + ')')
    }
    g.fillStyle = gradient
    g.fillRect(0, 0, 192, 192)
  })
  const beam = texture(128, 256, g => {
    const gradient = g.createLinearGradient(0, 0, 128, 0)
    for (const [p, a] of [[0,0], [.16,.55], [.42,1], [.64,.94], [.86,.52], [1,0]]) {
      gradient.addColorStop(p, 'rgba(255,255,255,' + a + ')')
    }
    g.fillStyle = gradient
    g.fillRect(0, 0, 128, 256)
    g.globalCompositeOperation = 'destination-in'
    const fade = g.createLinearGradient(0, 0, 0, 256)
    fade.addColorStop(0, '#fff')
    fade.addColorStop(.26, '#ffffff8a')
    fade.addColorStop(1, '#ffffff00')
    g.fillStyle = fade
    g.fillRect(0, 0, 128, 256)
  })
  const bank = texture(512, 128, g => {
    g.fillStyle = '#0a1024'
    g.fillRect(0, 0, 512, 128)
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) {
      const x = 32 + i*64, y = 32 + j*64
      const shape = g.createRadialGradient(x,y,0,x,y,36)
      shape.addColorStop(0, '#fff')
      shape.addColorStop(.62, '#fff')
      shape.addColorStop(.7, '#b4ccff')
      shape.addColorStop(.8, '#283a64')
      shape.addColorStop(1, '#101429')
      g.fillStyle = shape
      g.fillRect(x-32, y-32, 64, 64)
    }
  })
  const lamps = panels()
  for (let i = 0; i < 10; i++) {
    const a = tau*(i+.5)/10
    const tint = color(side(sin(a)))
    const white = color(0xe1ecff)
    const deflect = -Math.sign(sin(a))
    steel.add(a, r, y+.12, .2, .97, dark)
    steel.add(a, r-.2, y, 2.23, .67, metal)
    lamps.add(a, r-.26, y, 2.19, .56, white)
    glows.add(a, r-.38, y, 15, 10, tint)
    glows.add(a, r-.39, y, 6.1, 3.4, white)
    glows.add(a, r-.4, y, 10.7, .2, white)
    beams.add(a, r-.7, y-3, 3.1, 6, tint, .7*deflect, 0, 1, .12, deflect*4)
    beams.add(a, r-.75, y-3, 2.3, 6, white, -.7*deflect, 0, 1, .18, -deflect*2.2)
  }
  for (let i = 0; i < 4; i++) for (const bankSide of [-1, 1]) {
    const a = tau*i/4 + bankSide*.592
    const offset = Math.sign(sin(a))
    const tint = color(side(offset))
    for (let j = 0; j < 3; j++) {
      const t = a + offset * j*.046
      const h = 3.87 + j*.08
      lights.add(t, r-.1, h, .32, .12, tint)
      glows.add(t, r-.26, h, 5, 3, tint.clone().multiplyScalar(.45))
      glows.add(t, r-.27, h, 2.8, .08, color(0xe1f2ff))
      beams.add(t, r-.6, h-2.7, 1.15, 5.4, tint, 0, 0, 1, .17, -offset*3.7)
    }
  }
  glows.add(0, 10, 3.25, 17, 8, color(0x1347b0))
  glows.add(0, 10, 1.65, 19, 5, color(0x081a66))
  for (const s of [-1, 1]) {
    glows.add(s*.57, 9.5, 2.1, 10, 7.5, color(s > 0 ? 0x0051b5 : 0x5d0829))
    beams.add(s*.47, 10.1, 3.3, 2.5, 7, color(0x4a97ff), 0, 0, 1, .06, -s*4)
    beams.add(s*.54, 10.1, 3.3, 1.4, 7, color(0x70beff), 0, 0, 1, .06, -s*4.25)
  }
  steel.build(scene)
  lights.build(scene, { fog: false })
  lamps.build(scene, { map: bank, fog: false })
  const additive = { fog: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false }
  const haze = glows.build(scene, { ...additive, map: halo, opacity: .44 })
  const shafts = beams.build(scene, { ...additive, map: beam, opacity: .34 })
  return (time, lite) => {
    shafts.visible = !lite
    shafts.rotation.y = sin(time*.52) * .004
    haze.material.opacity = .56 + .023 * sin(time*1.66)
  }
}

// SwiftShader pays for every blended pixel. Bake the distant bowl into the
// upper half of one atlas, with the canvas and ring equipment along the bottom.
function panorama(g, random) {
  g.fillStyle = '#050919'
  g.fillRect(0, 0, 1536, 512)
  const people = spectatorMap(random).image
  for (let row = 0; row < 35; row++) {
    const h = 16 + row * .73
    const y = 80 + row*8
    g.globalAlpha = row > 24 ? .19 : .31
    for (let i = 0; i < 1536; i += h*.41) {
      g.drawImage(people, Math.floor(random()*8)*128, 0, 128, 192,
        i, y + random()*5, h*.65, h)
    }
  }
  g.globalAlpha = 1
  g.fillStyle = '#0509166b'
  g.fillRect(0, 0, 1536, 512)
  for (let i = 0; i < 985; i++) {
    g.fillStyle = 'rgba(184,218,255,' + (.22 + .78*random()) + ')'
    const s = .6 + 1.8*random()
    g.fillRect(random()*1536, 85+random()*265, s, s)
  }
  for (const y of [183, 267]) {
    g.fillStyle = '#050815'
    g.fillRect(0, y-10, 1536, 20)
    for (let x = 0; x < 1536; x += 128) {
      g.fillStyle = x < 768 ? '#cf1535' : '#09a5ee'
      g.fillRect(x, y-10, 127, 1)
      g.fillRect(x, y+9, 127, 1)
      logo(g, x+15, y, 13)
      g.font = 'italic 900 12px Arial'
      g.fillText('SUNLINE', x+30, y+4)
      for (let i = 0; i < 6; ++i) g.fillRect(x+91+i*5, y-4, 2, 8)
    }
  }
  g.fillStyle = '#030817'
  g.fillRect(0, 349, 1536, 35)
  g.fillStyle = '#9a1338'
  g.fillRect(0, 350, 768, 2)
  g.fillStyle = '#0a81cc'
  g.fillRect(768, 350, 768, 2)
  g.fillStyle = '#29395a'
  for (let x = 0; x < 1536; x += 23) {
    g.fillRect(x, 118, 23, 2)
    g.fillRect(x, 133, 23, 2)
    g.save()
    g.translate(x, 118)
    g.rotate(.59)
    g.fillRect(0, 0, 27, 2)
    g.restore()
  }
  g.globalCompositeOperation = 'lighter'
  for (const s of [-1, 1]) {
    for (const angle of [.31, .94, 1.57]) {
      const x = 768 + s * angle * 489
      const color = s < 0 ? '#d91232' : '#0a8aff'
      const haze = g.createRadialGradient(x, 154, 0, x, 154, 199)
      haze.addColorStop(0, '#ffffffa0')
      haze.addColorStop(.16, color + '56')
      haze.addColorStop(1, color + '00')
      g.fillStyle = haze
      g.fillRect(x-200, 0, 400, 354)
      for (const ray of [-1, 1]) {
        const beam = g.createLinearGradient(0, 154, 0, 296)
        beam.addColorStop(0, ray === s ? '#aadfff4b' : color + '6c')
        beam.addColorStop(1, '#00000000')
        g.fillStyle = beam
        g.beginPath()
        g.moveTo(x+ray*21, 154)
        g.lineTo(x+ray*7, 154)
        g.lineTo(x+ray*48, 297)
        g.lineTo(x+ray*114, 297)
        g.fill()
      }
      g.fillStyle = '#ffffff'
      for (let i = 0; i < 16; ++i) {
        g.beginPath()
        g.arc(x + (i%8-3.5)*10, i < 8 ? 149 : 159, 4.25, 0, tau)
        g.fill()
      }
      g.fillStyle = '#e4ebff55'
      g.fillRect(x-106, 154, 212, 1)
    }
    for (let i = 0; i < 3; i++) {
      const x = 768 + s*(289+i*22), y = 151-i*3
      const light = s < 0 ? '#ed1738' : '#09baff'
      const ray = g.createLinearGradient(0, y, 0, 309)
      ray.addColorStop(0, light + '7a')
      ray.addColorStop(1, '#00000000')
      g.fillStyle = ray
      g.beginPath()
      g.moveTo(x-2, y); g.lineTo(x+2, y)
      g.lineTo(x-s*96+13, 309); g.lineTo(x-s*96-13, 309)
      g.fill()
      const halo = g.createRadialGradient(x, y, 0, x, y, 61)
      halo.addColorStop(0, light+'40')
      halo.addColorStop(1, light+'00')
      g.fillStyle = halo
      g.fillRect(x-62, y-62, 124, 124)
      g.fillStyle = light
      g.fillRect(x-6, y-2, 12, 4)
    }
  }
  g.globalCompositeOperation = 'source-over'
  const roof = g.createLinearGradient(0, 0, 0, 107)
  roof.addColorStop(0, '#040710')
  roof.addColorStop(1, '#04071000')
  g.fillStyle = roof
  g.fillRect(0, 0, 1536, 107)
}

function softwareArena(scene, random) {
  const map = texture(1536, 1024, g => {
    panorama(g, random)
    g.drawImage(matMap(random, 512).image, 0, 512)
    g.fillStyle = '#8099c827'
    g.fillRect(0, 512, 512, 512)
    // A narrow strip with a highlight and a shaded lip stands in for each tube.
    const palette = ['#c01032', '#005fd3', '#bfcede', '#141d38']
    for (const [index, paint] of palette.entries()) {
      const y = 538 + 64*index
      const shade = g.createLinearGradient(0, y, 0, y+48)
      shade.addColorStop(0, '#ddebff')
      shade.addColorStop(.26, paint)
      shade.addColorStop(.61, paint)
      shade.addColorStop(1, '#060b1c')
      g.fillStyle = shade
      g.fillRect(536, y, 80, 48)
    }
    for (const s of [-1, 1]) {
      const x = s < 0 ? 700 : 880
      const shade = g.createLinearGradient(x, 0, x+120, 0)
      shade.addColorStop(0, '#101635')
      shade.addColorStop(.15, palette[s < 0 ? 0 : 1])
      shade.addColorStop(.7, s < 0 ? '#8c102d' : '#052b8d')
      shade.addColorStop(1, '#060b28')
      g.fillStyle = shade
      g.fillRect(x, 532, 120, 460)
      g.fillStyle = '#090e20'
      g.fillRect(x, 557, 120, 11)
      g.fillRect(x, 956, 120, 11)
      g.fillStyle = '#dce9ff'
      logo(g, x+60, 610, 45)
      g.save()
      g.translate(x+80, 922)
      g.rotate(-PI/2)
      g.font = 'italic 900 60px Arial'
      g.fillText('SUNLINE', 0, 0, 266)
      g.restore()
    }
  })
  map.colorSpace = T.NoColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const positions = [], uvs = [], indices = []
  function quad(a, b, c, d, x, y, w, h) {
    const index = positions.length/3
    positions.push(...a, ...b, ...c, ...d)
    uvs.push(x, y, x+w, y, x+w, y+h, x, y+h)
    indices.push(index, index+1, index+2, index, index+2, index+3)
  }
  function face(ax, az, bx, bz, y, height, ...tile) {
    quad([ax,y,az], [bx,y,bz], [bx,y-height,bz], [ax,y-height,az], ...tile)
  }
  quad([-3.5,0,-3.5], [3.5,0,-3.5], [3.5,0,3.5], [-3.5,0,3.5], 1, 513, 510, 510)
  for (const s of [-1, 1]) {
    // Round each pad by wrapping its label over a shallow convex profile.
    const pad = (t, top) => {
      const curve = (t*2 - 1)**4
      return [s*(2.72 + .27*t + .034*curve), top ? 1.48-.044*curve : .12+.044*curve,
        -2.99 + .27*t - .034*curve]
    }
    for (let j = 0; j < 6; j++) {
      const a = j/6, b = (j+1)/6
      quad(pad(a,true), pad(b,true), pad(b,false), pad(a,false),
        (s < 0 ? 818 : 882) + 116*s*a, 534, 116*s/6, 456)
    }
    face(s*1.524, -2.964, s*1.456, -2.964, 1.27, .94, 550, 745, 44, 10)
    for (const y of [.37, .66, .95, 1.24]) {
      face(s*1.535, -2.957, s*1.445, -2.957, y, .029, 550, 670, 44, 20)
    }
  }
  for (const [i, y] of [.38,.67,.96,1.25].entries()) {
    const stripe = tint => [546, 539 + 64*(i === 1 ? 3 : i === 2 ? 2 : tint), 60, 46]
    face(-1.5, -3, 1.5, -3, y, .05, ...stripe(2))
    for (const s of [-1, 1]) {
      const tile = stripe(s < 0 ? 0 : 1)
      face(s*1.5, -3, s*3, -3, y, .05, ...tile)
      face(s*3, -3, s*3, 3, y, .05, ...tile)
    }
  }
  for (let i = 0; i < 24; i++) {
    const a = (i-12)*PI/24, b = a+PI/24
    face(13*sin(a), -13*cos(a), 13*sin(b), -13*cos(b), 8.5, 13.6, 64*i, 1, 64, 510)
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  // These are final display colors. Sample directly without PBR, fog or tone mapping.
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({
    side: T.DoubleSide, uniforms: { atlas: { value: map } },
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = vec2(uv.x / 1536., 1. - uv.y / 1024.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 coord;
      uniform sampler2D atlas;
      void main() { gl_FragColor = texture2D(atlas, coord); }`
  }))
  mesh.renderOrder = 50
  scene.add(mesh)
  return () => {}
}

export function makeArena(scene, software = false) {
  let seed = 314159
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  if (software) return softwareArena(scene, random)
  boxingRing(scene, random)
  const flashes = stands(scene, random)
  const lighting = rig(scene)
  return (time, lite) => {
    lighting(time, lite)
    flashes(time)
  }
}
