import * as T from './three.js'

const pi = Math.PI
const { sin, cos, abs, pow, exp } = Math
const palettes = new Map()
const shapes = new Map()
let hide

// Every circumferential section has its own front, side and back elevations.
// Rows 6–10 roll the fingertips inwards over the recessed palm.
const fist = [
  // half width, side y/z, back y/z, palm y/z
  [58,-157,  0, -157,37, -157,-34],
  [62,-124,  1, -122,50, -126,-44],
  [69, -96,  1,  -88,54,  -98,-52],
  [76, -72,  2,  -66,58,  -70,-53],
  [82, -52,  3,  -46,64,  -41,-50],
  [86, -33,  3,  -26,69,  -14,-40],
  [89, -17,  2,   -8,72,    9,-28],
  [90,  -8,  1,    5,74,   14,-33],
  [91,   0,  0,   17,74,   -6,-45],
  [91,  10, -2,   30,72,  -14,-61],
  [89,  23, -4,   43,68,    3,-74],
  [87,  40, -6,   58,62,   23,-84],
  [82,  58, -9,   73,51,   47,-81],
  [73,  77,-12,   88,34,   73,-66],
  [55,  91,-14,   99,13,   92,-45],
  [29, 100,-16,  104,-2,  101,-30],
  [ 0, 104,-16,  105,-16, 105,-16],
]

// A curved thumb tucked below the knuckles. Each row gives the center,
// radii and the tilt of the local cross section in the XY plane.
const thumb = [
  [32,-144,-20,20,17, 0],
  [41,-111,-26,33,32,-.18],
  [55, -86,-32,39,40,-.42],
  [67, -64,-39,41,47,-.31],
  [76, -41,-46,37,45,-.16],
  [75, -18,-54,35,42, .23],
  [67,   0,-63,31,36, .71],
  [55,  10,-68,25,27,1.20],
  [40,  14,-69, 0, 0,1.45]
]

// The thick rolled lip, light channel and overlapping hook-and-loop strap.
const wrap = [
  [1,1,-231], [48,30,-232], [64,46,-235], [69,51,-232],
  [70,52,-226], [70,52,-221], [72,55,-217], [73,56,-213],
  [74,58,-182], [75,59,-162], [74,58,-158], [71,55,-156],
  [71,55,-146], [72,56,-140], [70,54,-133], [65,49,-130],
  [56,41,-132]
]

function section(rows, t) {
  const i = Math.min(rows.length-2,Math.floor(t)), f = t-i
  const a = rows[Math.max(0,i-1)], b = rows[i], c = rows[i+1], d = rows[Math.min(rows.length-1,i+2)]
  return b.map((v,k) => v + f*.5 * ((c[k]-a[k]) + f * (
    2*a[k]-5*v+4*c[k]-d[k] + f*(3*(v-c[k])+d[k]-a[k]))))
}

// Sample the shells in millimetres. Keep a separate UV seam while sharing
// lighting normals across the join to avoid a highlight discontinuity.
function surface(cols, rows, sample) {
  const position = [], uv = [], indices = []
  for (let j=0; j<=rows; j++) {
    const v = j/rows
    for (let i=0; i<=cols; i++) {
      const u = i/cols
      const [x,y,z,t=v] = sample((u-.25)*2*pi,v)
      position.push(x*.001,y*.001,z*.001)
      uv.push(u,t)
      if (i<cols && j<rows) {
        const a = (cols+1)*j+i, b = a+cols+1
        indices.push(a,a+1,b, a+1,b+1,b)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const normals = geometry.attributes.normal
  const n = new T.Vector3(), q = new T.Vector3()
  for (let i=0; i<=rows; i++) {
    const a = (cols+1)*i
    n.fromBufferAttribute(normals,a).add(q.fromBufferAttribute(normals,a+cols)).normalize()
    normals.setXYZ(a,n.x,n.y,n.z)
    normals.setXYZ(a+cols,n.x,n.y,n.z)
  }
  return geometry
}

const bell = x => exp(-x*x)
const oval = a => a * (1 + .16 * (1 - a*a))
function sculpt(side,lite) {
  const mirror = -side
  const back = surface(lite?36:64,lite?32:56,(a,v) => {
    const row = v*16, [radius,sy,sz,by,bz,py,pz] = section(fist,row)
    const c = cos(a), s = sin(a), palm = c<0
    let x = radius * oval(s)
    let y = sy + ((palm ? py : by)-sy)*c*c
    let z = sz + ((palm ? pz : bz)-sz)*pow(abs(c),.81)
    // Fullness over the index and middle knuckles, softer pinky edge.
    const across = x*mirror
    const crown = bell((row-13)/3)
    const scallop = cos((across-14)*pi/23) * bell(across/72)
    y += crown*(scallop*1.6 + .052*across) + 1.5*s*mirror
    x += mirror*(bell((row-6)/4)*4 - bell((row-12)/3)*3)
    z += c * (crown*1.15*scallop + 1.1 * cos(7*a+v*11) * bell((row-4)/3))
    // Compression creases where the padded hand enters the cuff.
    const wrinkles = bell((row-1.45)/1.1) * (sin(21*a+2*row)+.65*cos(34*a-row))
    const tuck = palm ? bell((row-4.9)/2) * (cos(13*a+3*row)*1.1+sin(25*a-2*row)) : 0
    z += c * (1.3*wrinkles+tuck)
    x += s * wrinkles
    if (row===16) return [0,105,-16]
    return [x,y,z]
  })
  const digit = surface(lite?24:36,lite?16:28,(a,v) => {
    const [x,y,z,rx,rz,tilt] = section(thumb,v*8)
    const folds = 1 + .047*sin(35*v + 2*cos(a))*bell((v-.53)/.16)
    return [mirror*x + rx*sin(a)*cos(tilt)*folds,
      y + mirror*rx*sin(a)*sin(tilt)*folds,
      z + rz*cos(a)*folds]
  })
  const wrist = surface(lite?28:48,lite?16:32,(a,v) => {
    const [w,d,y] = section(wrap,v*16)
    const t = v*16
    const uv = t<6 ? t*.025 : t>10 ? .85+(t-10)*.025 : .15+(y+217)/59*.7
    return [w*oval(sin(a)),y,d*oval(cos(a)),uv]
  })
  const stripe = surface(lite?28:48,lite?2:4,(a,v) => {
    const [w,d,y] = section(wrap,11.37+.58*v)
    const bulge = .5+.75*sin(v*pi)
    return [(w+bulge)*oval(sin(a)),y,(d+bulge)*oval(cos(a))]
  })
  return {back,digit,wrist,stripe}
}

function canvas(w,h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d')
}

function colorMap(ctx) {
  const map = new T.CanvasTexture(ctx.canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  map.wrapS = T.RepeatWrapping
  return map
}

// Small tile of multi-scale hide grain. Deriving the normal from a height
// field makes the pores respond to the moving lights on every glove.
function hideMap() {
  const n = 256, ctx = canvas(n,n), pixels = ctx.createImageData(n,n)
  const h = new Float32Array(n*n)
  let seed = 42
  function noise() {
    seed = Math.imul(1664525,seed) + 1013904223 | 0
    return (seed>>>0) / 4294967296
  }
  for (let k=0; k<n*n; k++) h[k] = noise()*.31
  for (let i=0; i<8600; i++) {
    const x = (noise()*n)|0, y = (noise()*n)|0
    const r = 1+noise()*3, d = .35+noise()*.35
    for (let u=-4; u<=4; u++) for (let v=-4; v<=4; v++) {
      const height = 1-(u*u+v*v*1.35)/(r*r)
      if (height>0) h[((y+v)&255)*n+((x+u)&255)] += d*height*height
    }
  }
  for (let i=0; i<h.length; i++) {
    const x = i%256, row = i-x
    pixels.data[i*4] = 128+64*(h[row+((x-1)&255)]-h[row+((x+1)&255)])
    pixels.data[i*4+1] = 128+64*(h[(i+256)&65535]-h[(i-256)&65535])
    pixels.data[i*4+2] = 251
    pixels.data[i*4+3] = 255
  }
  ctx.putImageData(pixels,0,0)
  const map = new T.CanvasTexture(ctx.canvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(5,3)
  return map
}

const black = '#11131e', dark = '#080910', steel = '#464856', pearl = '#f8f6ed'

function line(c,path,color,w,dash=[]) {
  c.strokeStyle=color
  c.lineWidth=w
  c.setLineDash(dash)
  c.stroke(path)
  c.setLineDash([])
}

function shape(c,points,color) {
  const path = new Path2D(points)
  c.fillStyle = color
  c.fill(path)
  return path
}

function sew(c,path,thread='#c3b9b3',scale=1) {
  c.lineJoin='round'
  line(c,path,'#06050b9c',8*scale)
  line(c,path,'#07060c',4*scale)
  line(c,path,thread,1.6*scale,[4*scale,3*scale])
}

function word(c,x,y,w,h) {
  c.save()
  c.translate(x,y)
  c.scale(w/145,h/27)
  c.transform(1,0,-.19,1,0,0)
  c.translate(-72.5,-13.5)
  const N = 'M0 27V0H7L15 14V0H22V27H15L7 13V27Z'
  for (const [offset,path] of [
    [0,'M21 0V6H7V10H17L21 14V23L17 27H0V21H14V17H4L0 13V4L4 0Z'],
    [24,'M0 0H7V21H14V0H21V23L17 27H4L0 23Z'],
    [48,N],
    [73,'M0 0H7V21H17V27H0Z'],
    [92,'M0 0H7V27H0Z'],
    [102,N],
    [127,'M0 0H18V6H7V10H17V17H7V21H18V27H0Z']
  ]) {
    c.save()
    c.translate(offset,0)
    shape(c,path,pearl)
    c.restore()
  }
  c.restore()
}

function mark(c,x,y,scale,aspect,ink=pearl,streak="#ffffffad") {
  c.save()
  c.translate(x,y)
  c.scale(scale,scale*aspect)
  c.transform(1,0,-.22,1,0,0)
  // Split S above two parallel speed lines.
  shape(c,'M-63 -7 L-36 -36 H70 L51 -15 H-25 L-31 -8 H32 L48 8 L21 36 H-73 L-53 15 H11 L18 8 H-47Z',ink)
  shape(c,'M-67 -36 H-43 L-62 -15 H-87 Z M-103 -36 H-73 L-81 -28 H-111Z',streak)
  shape(c,'M49 15 H73 L54 36 H30 Z M73 28 H99 L92 36 H66Z',streak)
  c.restore()
}

function shade(c,y0,y1,stops) {
  const g = c.createLinearGradient(0,y0,0,y1)
  for (const [f,color] of stops) g.addColorStop(f,color)
  c.fillStyle=g
  c.fillRect(0,y0,c.canvas.width,y1-y0)
}

function vents(c,x,y,rows,count) {
  for (let j=0; j<rows; j++) {
    for (let i=0; i<count; i++) {
      const dx = x + 11*i + (j%2)*5
      const dy = y + 13*j
      for (const shift of [1.4,0]) {
        c.beginPath()
        c.ellipse(dx,dy+shift,2.6,3.1,0,0,2*pi)
        c.fillStyle = shift ? '#ffffff48' : '#030307'
        c.fill()
      }
    }
  }
}

function coverMap(base,shadow,bright) {
  const c = canvas(1024,1024)
  c.fillStyle = base
  c.fillRect(0,0,1024,1024)
  // Black goatskin palm insert, fluted channels and ventilated grip bar.
  const palm = shape(c,'M543 444 Q758 401 992 444 L943 491 C919 534 947 696 977 795 L995 1024 H540 L560 796 C592 662 609 540 582 502Z',black)
  c.save()
  c.clip(palm)
  shade(c,445,1024,[[0,'#020309'],[.25,'#181a25'],[.61,'#323342'],[1,'#090912']])
  for (let i=0; i<4; i++) {
    const x = 675 + i*61
    const ridge = new Path2D('M'+x+' 462 q-4 119 '+(i-1.5)*17+' 224')
    line(c,ridge,dark,12)
    line(c,ridge,'#52515d',2)
    c.save()
    c.translate(6,0)
    line(c,ridge,'#727082',1.65,[6,4])
    c.restore()
  }
  shape(c,'M568 616 Q760 780 968 616 L962 705 Q779 882 570 704Z','#090913')
  line(c,new Path2D('M572 646 Q768 808 960 646'),shadow,14)
  line(c,new Path2D('M572 647 Q768 809 960 647'),bright,3.4)
  for (let i=0; i<3; i++) {
    const x = 701+i*47
    vents(c,x,573,5,3)
  }
  for (const sign of [-1,1]) {
    c.save()
    c.translate(768,0)
    c.scale(sign,1)
    const gusset = new Path2D('M177 610 Q126 710 104 790 Q95 930 68 990')
    line(c,gusset,'#080810',20)
    line(c,gusset,shadow,10)
    c.translate(-13,0)
    line(c,gusset,'#95919b',2,[7,4])
    c.restore()
  }
  for (let i=0; i<5; i++) {
    const count=9-i*2
    vents(c,768-5.5*(count-1),810+i*16,1,count)
  }
  c.restore()
  sew(c,palm,'#777783',1.15)
  for (const s of [-1,1]) {
    c.save()
    c.translate(768,0)
    c.scale(s,1)
    const seam = new Path2D('M185 375 Q105 423 0 409')
    line(c,seam,shadow,9)
    line(c,seam,'#07030c71',3)
    line(c,new Path2D('M178 370 Q100 414 0 400'),bright,2.4,[6,5])
    vents(c,25,315,3,6)
    c.restore()
  }
  // Rubberized side rails and the twin topstitch around the striking pad.
  for (const s of [-1,1]) {
    c.save()
    c.translate(256,0)
    c.scale(s,1)
    shape(c,'M277 1010 L117 803 Q90 763 89 704 Q135 772 199 795 L306 452 L311 789 L266 923Z',shadow)
    shape(c,'M217 764 L287 473 L301 415 L304 797 L265 906Z',black)
    shape(c,'M124 772 L205 818 L221 865 L140 803Z',bright)
    shape(c,'M187 705 L261 421 L251 561 L206 750Z',dark)
    shape(c,'M199 714 L249 521 L213 746Z',bright)
    const edge=new Path2D('M180 1011 L95 848 Q58 762 96 663 L157 457 Q194 306 212 210')
    line(c,edge,'#36091a40',10)
    line(c,edge,'#09031070',4)
    c.translate(-6,0)
    line(c,edge,bright,1.8,[5,4])
    c.restore()
  }
  c.save()
  c.beginPath()
  c.rect(512,320,512,355)
  c.clip()
  shade(c,355,665,[[0,'#00000000'],[.23,'#06021282'],[.36,'#00000afa'],[.5,'#02010ac9'],[.79,'#00000b15'],[1,'#00000000']])
  c.restore()
  shade(c,806,1024,[[0,'#00000000'],[.43,'#0602105a'],[.74,'#07020add'],[1,'#000009f0']])
  mark(c,256,511,.93,2.35)
  word(c,256,640,145,37)
  return colorMap(c)
}

function cuffMap(base,shadow,bright) {
  const c = canvas(1024,256)
  shade(c,0,256,[[0,dark],[.1,black],[.15,shadow],[.25,base],[.65,base],[.84,shadow],[.88,dark],[.95,'#222431'],[1,black]])
  for (let x=0; x<1024; x+=4) {
    c.fillStyle='#00000944'
    c.fillRect(x,44,1.6,166)
  }
  for (const y of [18,47,207,226]) {
    sew(c,new Path2D('M0 '+y+' H1024'),y===18||y===226?steel:bright,1.05)
  }
  for (const x of [256,768]) {
    c.save()
    c.translate(x,128)
    const badge=shape(c,'M-125 -37 L-103 -58 H126 L125 39 L103 58 H-125Z',black)
    sew(c,badge,'#b8b6bb',1.1)
    for (const side of [-1,1]) {
      c.save()
      c.translate(side*91,0)
      for (let i=-1; i<=1; i++) {
        c.translate(0,i*21)
        shape(c,'M-12 -5H12L9 5H-15Z','#393943')
        c.translate(0,-i*21)
      }
      c.restore()
    }
    mark(c,0,3,.58,1.60,dark,dark)
    mark(c,0,0,.58,1.60,'#747581','#535560')
    c.restore()
  }
  for (const x of [0,512,1024]) {
    for (let i=-3; i<=3; i++) {
      c.save()
      c.translate(x+i*21,128)
      shape(c,'M-18 39 L-2 -39 H10 L-6 39Z',i===0?pearl:shadow)
      c.restore()
    }
  }
  return colorMap(c)
}

function thumbMap(base,shadow,bright) {
  const c = canvas(512,512)
  shade(c,0,512,[[0,base],[.57,base],[.8,shadow],[1,dark]])
  const seam = new Path2D('M-5 417 C35 359 57 116 73 41 Q119 -12 181 41 C202 128 213 334 256 437')
  line(c,seam,shadow,10)
  line(c,seam,'#100918',3)
  const join = new Path2D('M311 509 Q357 390 330 258 Q312 188 358 45')
  line(c,join,shadow,8)
  line(c,join,'#180919',2)
  c.save()
  c.translate(-6,0)
  line(c,join,bright,1.7,[4,3])
  c.restore()
  c.translate(9,5)
  line(c,seam,bright,1.75,[5,4])
  return colorMap(c)
}

function materials(blue) {
  if (!hide) hide = hideMap()
  const colors = blue ? ['#0753f8','#071e7e','#6bdfff'] : ['#d90817','#73031b','#ff8056']
  const leather = (map,roughness) => new T.MeshStandardMaterial({
    map, normalMap:hide, normalScale:new T.Vector2(.25,.25),
    roughness, metalness:.10, envMapIntensity:.48
  })
  return {
    back:leather(coverMap(...colors),.48),
    digit:leather(thumbMap(...colors),.46),
    wrist:leather(cuffMap(...colors),.47)
  }
}

export function makeGlove(side,blue,lite=false) {
  const key = lite ? 2*side : side
  if (!shapes.has(key)) shapes.set(key,sculpt(side,lite))
  if (!palettes.has(blue)) palettes.set(blue,materials(blue))
  const geo = shapes.get(key), skin = palettes.get(blue)
  const light = new T.MeshStandardMaterial({
    color:0x30323a, emissive:blue ? 0x54eaff : 0xff4326,
    emissiveIntensity:2.3, roughness:.22, metalness:.18
  })
  const root = new T.Group()
  for (const part of ['back','digit','wrist','stripe']) {
    const mesh = new T.Mesh(geo[part],part==='stripe' ? light : skin[part])
    mesh.name = part
    root.add(mesh)
  }
  return {root,light}
}
