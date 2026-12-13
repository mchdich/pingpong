import * as T from './three.js'
import { mergeGeometries } from './merge.js'
import { RoundedBoxGeometry } from './rounded.js'

// Panels are modeled in millimetres, facing +Z. Bake their local transforms
// and paint into the geometry, so only complete joints move during play.
const ink = 0x080b13, seal = 0x111622, rubber = 0x212733
const carbon = 0x242c3a, iron = 0x49566c, steel = 0x8193ab, silver = 0xc9d8e8
const navy = 0x0b205b, cobalt = 0x123dcb, blue = 0x2063f4, ice = 0x55b9ff
const sides = [-1,1]
const pi = Math.PI
const Y = new T.Vector3(0,1,0)

// Make a custom surface from ordered rows, with smooth normals within a
// row of plates and hard breaks at the gaps between them.
function surface(rows, flip=false, wrap=false) {
  const pos = [], faces = [], n = rows[0].length
  for (const row of rows) for (const p of row) pos.push(...p)
  for (let j=1;j<rows.length;j++) {
    for (let i=0;i<(wrap ? n : n-1);i++) {
      const a=(j-1)*n+i, b=(j-1)*n+(i+1)%n, c=a+n, d=b+n
      if (flip) faces.push(a,b,c,b,d,c)
      else faces.push(a,c,b,b,c,d)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setIndex(faces)
  g.computeVertexNormals()
  return g
}

// Superelliptical sections describe the silhouette of a closed shell. The
// last two coordinates let the centreline curve in depth and laterally.
function shell(sections, exponent, segments) {
  const rows = []
  const signed = v => Math.sign(v)*Math.abs(v)**exponent
  for (const [y,rx,rz,z=0,x=0] of sections) {
    const row = []
    for (let j=0;j<segments;j++) {
      const a = j*pi*2/segments
      row.push([x+rx*signed(Math.sin(a)),y,z+rz*signed(Math.cos(a))])
    }
    rows.push(row)
  }
  const cap = ([y,,,z=0,x=0]) => Array(segments).fill([x,y,z])
  rows.unshift(cap(sections[0]))
  rows.push(cap(sections.at(-1)))
  return surface(rows,false,true)
}

// A bevel follows each polygon in 3D. Faces, bevel and edge have separate
// normals, so a narrow strip catches a studio light across the silhouette.
function panel(points, bevel, depth, crown) {
  const center = [0,0,0]
  let area = 0
  for (let i=0;i<points.length;i++) {
    const p=points[i], q=points[(i+1)%points.length]
    area += p[0]*q[1]-q[0]*p[1]
    for (let k=0;k<3;k++) center[k] += p[k]/points.length
  }
  if (area < 0) points.reverse()
  const inner = points.map(([x,y,z]) => {
    const f = Math.min(.19,bevel/Math.max(1,Math.hypot(x-center[0],y-center[1])))
    return [x+(center[0]-x)*f,y+(center[1]-y)*f,z+bevel*.67]
  })
  const back = points.map(([x,y,z])=>[x,y,z-depth])
  center[2] += bevel*.67+crown
  const cap = Array(points.length).fill(center)
  return mergeGeometries([
    surface([inner,cap],true,true),
    surface([points,inner],true,true),
    surface([back,points],true,true)
  ])
}

export function makeBoxer() {
  const root = new T.Group()
  root.name = 'Cobalt'
  const metal = new T.MeshStandardMaterial({vertexColors:true,metalness:.68,roughness:.31})
  const matte = new T.MeshStandardMaterial({vertexColors:true,metalness:.23,roughness:.56})
  const polish = new T.MeshStandardMaterial({vertexColors:true,metalness:.82,roughness:.19})
  const light = new T.MeshStandardMaterial({color:0x020b14,emissive:0x00bcff,emissiveIntensity:1.08,toneMapped:false})
  const eyes = new T.MeshStandardMaterial({color:0x050915,emissive:0x07f4ff,emissiveIntensity:1.15,toneMapped:false})
  const glass = new T.MeshStandardMaterial({color:0x00102a,emissive:0x066bd3,emissiveIntensity:.9,toneMapped:false})
  const palette = new Map()
  let batches

  function add(g,tint,mat=metal) {
    if (g.index) g = g.toNonIndexed()
    g.deleteAttribute('uv')
    if (mat.vertexColors) {
      if (!palette.has(tint)) palette.set(tint,new T.Color(tint))
      const color = palette.get(tint)
      const data = new Float32Array(g.attributes.position.count*3)
      for (let i=0;i<data.length;i+=3) color.toArray(data,i)
      g.setAttribute('color',new T.BufferAttribute(data,3))
    }
    if (!batches.has(mat)) batches.set(mat,[])
    batches.get(mat).push(g)
  }

  function part(name,build) {
    const group = new T.Group()
    group.name = name
    batches = new Map()
    build()
    for (const [mat,geos] of batches) {
      const g = mergeGeometries(geos)
      // Taper the chest down to a compact waist while keeping all
      // mechanical sockets at their exact animation pivot locations.
      if (name==='Chassis') {
        const a = g.attributes.position
        for(let i=0;i<a.count;i++) {
          const width = T.MathUtils.smoothstep(a.getY(i),-410,-120)
          a.setX(i,a.getX(i)*(1+.17*width))
          a.setZ(i,a.getZ(i)*(1+.085*width))
        }
      }
      if (name==='Upper arm') g.scale(1.16,1,1.14)
      if (name==='Forearm') g.scale(1.075,1,1.07)
      g.scale(.001,.001,.001)
      const mesh = new T.Mesh(g,mat)
      mesh.name = name+' shell'
      group.add(mesh)
    }
    root.add(group)
    return group
  }

  function body(color,rows,exp=.8,n=20,mat=metal) {
    add(shell(rows,exp,n),color,mat)
  }
  function plate(side,color,outline,bevel=2,depth=7,crown=0,mat=metal) {
    add(panel(outline.map(([x,y,z])=>[side*x,y,z]),bevel,depth,crown),color,mat)
  }
  function box(color,w,h,d,x,y,z,radius=0,az=0,ay=0,mat=metal) {
    const g = radius ? new RoundedBoxGeometry(w,h,d,1,radius) : new T.BoxGeometry(w,h,d)
    g.rotateZ(az).rotateY(ay).translate(x,y,z)
    add(g,color,mat)
  }
  function disc(color,r,h,x,y,z,axis='y',mat=metal,n=20) {
    const g = new T.CylinderGeometry(r,r,h,n)
    if (axis==='x') g.rotateZ(pi/2)
    if (axis==='z') g.rotateX(pi/2)
    add(g.translate(x,y,z),color,mat)
  }
  function rod(color,r,a,b,mat=metal,n=8) {
    const u=new T.Vector3(...a), v=new T.Vector3(...b)
    const delta = v.clone().sub(u)
    const g = new T.CylinderGeometry(r,r,delta.length(),n)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(Y,delta.normalize()))
    const mid = u.lerp(v,.5)
    add(g.translate(mid.x,mid.y,mid.z),color,mat)
  }

  const head = part('Helmet',()=>{
    // Recessed flexible coupling below a cast jaw yoke.
    body(seal,[[-52,63,64,-13],[-86,67,68,-15],[-108,62,59,-18],[-119,44,44,-18]],.93,20,matte)
    body(carbon,[[154,56,67,-12],[132,96,98,-13],[91,112,111,-10],[39,115,115,-7],
      [-18,113,114,-1],[-65,88,104,3],[-92,62,76,24],[-103,46,54,41]],.8)
    body(ink,[[95,113,122,-5],[71,120,126,-4],[22,120,132,-1],[4,120,130,-1],[-8,111,122,1]],.75,24,polish)
    // Sloping crown with a central graphite channel and split racing stripe.
    body(iron,[[168,50,63,-22],[158,78,90,-13],[141,99,104,-8],[115,111,116,-5],
      [81,121,122,-5],[72,117,119,-5]],.78)
    body(carbon,[[180,39,51,-17],[171,70,81,-16],[152,97,105,-11],
      [123,114,117,-5],[88,117,121,-5],[83,115,119,-5]],.73)
    plate(1,ink,[[-10,88,133],[10,88,133],[8,167,92],[-8,167,92]],1,15,4,matte)
    for(const s of sides) {
      // Crown rails wrapping over the head toward the occipital shell.
      const rail = [
        [[10,84,134],[43,89,132],[63,99,123],[80,93,111]],
        [[9,132,120],[40,135,119],[62,140,111],[84,134,98]],
        [[8,175,85],[38,175,85],[60,173,78],[79,161,69]],
        [[8,190,21],[36,189,21],[55,187,21],[77,174,21]],
        [[8,187,-38],[36,186,-39],[56,183,-39],[75,172,-39]],
        [[9,169,-99],[36,165,-99],[56,160,-93],[77,148,-84]],
        [[10,121,-134],[41,121,-133],[64,117,-124],[87,110,-106]]
      ]
      const strip = (start,end,tint) => {
        const rows = rail.map(row=>row.slice(start,end).map(([x,y,z])=>[s*x,y,z]))
        add(surface(rows,s>0),tint)
      }
      strip(0,2,navy)
      strip(1,3,cobalt)
      strip(2,4,iron)
      for (const i of [0,3]) {
        const rows=rail.map(row=>{
          const [x,y,z]=row[i]
          return [[x*s,y,z],[x*s,y-(y<100?2:12),z-Math.sign(z)*18]]
        })
        add(surface(rows,i===0 ? s<0 : s>0),ink,matte)
      }
      plate(s,iron,[[2,163,100],[7,168,96],[9,93,132],[2,85,137]],.8,12,1)
      for (let j=0;j<3;j++) {
        const y=148-j*11,z=110+j*7
        plate(s,ink,[[17,y,z],[38,y+2,z],[38,y-2,z+3],[17,y-5,z+4]],.3,11,0,matte)
      }
      // Temple turbines, with small bolt heads and protective outer cage.
      disc(ink,58,28,110*s,37,-9,'x',matte)
      disc(iron,53,16,123*s,37,-9,'x')
      disc(navy,47,18,127*s,37,-9,'x')
      disc(steel,41,7,134*s,37,-9,'x',polish)
      disc(ink,36,9,135*s,37,-9,'x')
      disc(cobalt,28,8,138*s,37,-9,'x')
      disc(ink,16,10,138*s,37,-9,'x')
      disc(ice,10,2,144*s,37,-9,'x',light)
      for(let j=0;j<6;j++) {
        const a=j*pi/3
        disc(steel,3,3,137*s,37+44*Math.cos(a),-9+44*Math.sin(a),'x',polish,6)
      }
      plate(s,cobalt,[[67,128,114],[84,151,87],[115,125,70],[126,89,53],[123,51,63],[100,44,103],[82,71,118]],3,16,5)
      plate(s,steel,[[93,90,115],[108,99,96],[122,85,70],[111,72,97],[98,68,108]],1.8,6,1,polish)
      // Deep eye socket. The upper rim projects forward like a brow.
      plate(s,ink,[[0,54,140],[60,77,120],[103,66,95],[113,40,78],[90,9,98],[34,-5,136],[0,-2,143]],2,20,0,polish)
      plate(s,steel,[[0,62,146],[32,93,139],[83,112,118],[107,94,101],[109,68,99],[47,56,134],[9,39,145]],2.7,13,3)
      plate(s,carbon,[[0,67,150],[41,102,141],[80,110,123],[98,95,113],[51,77,138],[8,50,152]],2.1,8,3)
      plate(s,cobalt,[[10,70,154],[39,98,148],[79,109,130],[68,98,138],[36,85,150]],1.3,5,1)
      // Thin cyan optic with a second lower return and dark separator.
      plate(s,navy,[[9,34,149],[75,60,126],[102,60,102],[94,30,116],[43,10,143],[19,9,147]],1,4)
      plate(s,ice,[[10,34,151],[73,56,132],[101,56,111],[84,38,128],[37,16,148],[18,15,151]],.65,3,.8,glass)
      plate(s,ice,[[13,32,154],[73,52,136],[96,53,117],[82,42,131],[36,20,151],[19,19,154]],.4,3,.6,eyes)
      for(let i=0;i<3;i++) {
        const x=58+i*8,y=32+i*3,z=144-i*3
        plate(s,navy,[[x,y,z],[x+6,y+13,z-2],[x+6.9,y+13,z-2],[x+1.2,y,z]],.1,1,0,glass)
      }
      plate(s,ice,[[48,17,145],[85,34,125],[77,26,134],[50,14,146]],.5,2,.5,light)
      // Interlocking zygomatic and mandible plates.
      plate(s,iron,[[17,8,147],[70,15,136],[104,41,100],[116,21,73],[89,-34,108],[48,-46,136],[26,-19,149]],3,13,3)
      plate(s,silver,[[18,6,152],[71,14,142],[101,37,110],[85,7,134],[47,-10,153],[29,-11,154]],1.9,4,1,polish)
      plate(s,navy,[[90,3,128],[118,28,76],[117,-12,55],[90,-55,97],[65,-68,123],[55,-46,138]],2,16,2)
      plate(s,blue,[[100,3,115],[112,10,91],[99,-28,110],[74,-49,129],[67,-47,135]],1.5,5)
      plate(s,steel,[[105,-31,93],[97,-52,106],[69,-82,111],[43,-96,116],[39,-78,136],[72,-54,122]],3,18,3)
      plate(s,carbon,[[69,-69,127],[97,-42,112],[78,-73,121],[52,-91,127]],1.4,8)
      disc(ink,8,13,s*79,-36,124,'z',matte,12)
      disc(steel,4,6,s*79,-36,129,'z',polish,6)
    }
    // Protruding respirator, with recessed fins and a reinforced chin.
    plate(1,ink,[[-20,12,148],[20,12,148],[60,-22,144],[43,-75,135],[0,-87,147],[-43,-75,135],[-60,-22,144]],2,19,6,matte)
    plate(1,carbon,[[0,37,148],[22,-1,154],[40,-17,151],[0,-28,166],[-40,-17,151],[-22,-1,154]],2,8,3)
    for(const s of sides) {
      plate(s,steel,[[1,27,153],[11,12,156],[22,-4,157],[4,-13,166]],1.2,4,.6,polish)
      plate(s,iron,[[28,-12,156],[59,-21,147],[54,-60,143],[37,-73,146],[43,-30,155]],2,8,1)
      for(let i=0;i<4;i++) {
        const y=-26-10*i, w=39-2*i
        plate(s,i===0?steel:iron,[[2,y-3,161-i*2],[w,y+1,151-i],[w-1,y-4,151-i],[2,y-8,162-i*2]],.65,4)
      }
    }
    body(iron,[[-68,46,28,114],[-77,50,30,116],[-96,38,24,114],[-104,26,19,109]],.55,14)
    plate(1,carbon,[[-40,-70,144],[40,-70,144],[28,-95,142],[0,-100,143],[-28,-95,142]],2,6,2)
    box(ice,33,3.5,4,0,-82,149,0,0,0,light)
  })

  // Pivot the whole bellows assembly around the collar as the head leans.
  // The narrow upper coupling fits inside the helmet's jaw socket.
  const neck = part('Neck',()=>{
    body(seal,[[200,44,44],[180,59,59],[81,75,75],[50,82,82],[0,77,77]],1,20,matte)
    for(let i=0;i<7;i++) disc(i===1 ? steel : iron,85-3*i,8,0,54+19*i,0)
    for (const s of sides) {
      rod(steel,11,[90*s,32,15],[52*s,169,11])
      rod(ink,16,[90*s,32,15],[72*s,95,13],matte)
    }
  })

  const torso = part('Chassis',()=>{
    body(ink,[[78,100,91,-18],[70,108,99,-18],[29,129,110,-13],[-14,151,115,-13]],.8)
    body(iron,[[79,98,90,-18],[70,111,102,-18],[59,111,102,-18]],.8)
    body(carbon,[[51,114,103,-18],[32,146,114,-13],[18,168,118,-10]],.72)
    body(rubber,[[31,119,101,-10],[12,188,122,-9],[-27,224,129,-5],[-103,205,133,-9],
      [-175,171,115,-12],[-242,148,104,-8],[-344,125,94,-5],[-425,140,92,-8]],.75,20,matte)
    body(iron,[[-397,132,95,-4],[-408,144,103,-5],[-436,147,102,-6]],.72)
    for (const s of sides) {
      plate(s,carbon,[[61,61,48],[89,78,21],[175,48,6],[210,20,42],[120,-3,109],[75,18,97]],3,35,7)
      plate(s,iron,[[71,63,57],[96,67,47],[178,39,42],[130,40,83],[99,47,85]],2,16,2)
      plate(s,navy,[[68,54,76],[128,31,94],[190,34,57],[139,12,103],[84,18,107]],2,9,4)
      disc(ink,86,75,215*s,0,-7,'x',matte)
      disc(steel,80,14,230*s,0,-7,'x')
      plate(s,iron,[[54,38,63],[129,50,28],[202,22,29],[230,-9,30],[181,-36,101],[60,-34,132]],5,35,7)
      // Layered obliques and three nested abdominal guards.
      for(let i=0;i<4;i++) {
        const y=-134-i*50, w=189-i*14
        plate(s,i%2===0?iron:carbon,[[93,y,95],[w,y-2,46],[w-12,y-45,60],
          [125-i*6,y-71,87],[87,y-70,109]],3,24,4)
        plate(s,seal,[[w-6,y-22,59],[w-10,y-36,65],[126-i*7,y-60,97],[120-i*7,y-50,101]],1,7,2,matte)
        if (i<3) {
          const h=-151-i*76, z=140-i*12, width=119-i*13
          plate(s,carbon,[[3,h-10,z],[width-20,h+4,z-19],[width,h-13,z-31],
            [width-12,h-59,z-31],[21,h-77,z-7],[5,h-72,z-3]],5,19,6)
          plate(s,iron,[[9,h-12,z+5],[width-21,h,z-15],[width-4,h-14,z-25],
            [width-17,h-32,z-16],[16,h-48,z+8]],3,12,3)
          plate(s,i===0?cobalt:navy,[[6,h-50,z+5],[width-17,h-34,z-15],[width-22,h-44,z-16],[11,h-65,z]],1.4,6,1)
        }
      }
      // Pressed breastplate. The ridge across the top catches light while
      // the undercut floats clear of the abdomen as the chest turns.
      plate(s,ink,[[7,-2,129],[93,35,101],[178,15,84],[231,-20,52],
        [199,-123,83],[120,-151,125],[16,-136,138]],5,28,13,matte)
      plate(s,cobalt,[[9,-2,136],[94,30,109],[168,17,88],[228,-17,56],
        [217,-83,77],[194,-113,111],[136,-135,139],[51,-131,151],[13,-109,157]],5,18,22)
      plate(s,iron,[[11,-38,152],[61,-13,146],[131,4,120],[196,-20,100],
        [204,-67,112],[170,-108,139],[96,-126,157],[25,-111,164]],4,16,10)
      plate(s,carbon,[[19,-43,166],[109,-20,154],[176,-26,123],[198,-58,117],
        [160,-103,145],[100,-118,165],[21,-100,172]],4,14,9)
      plate(s,steel,[[15,-29,169],[63,-2,159],[152,11,133],[186,-9,123],
        [152,-13,142],[44,-31,172],[17,-45,176]],2.5,10,1)
      plate(s,blue,[[19,-21,174],[64,6,158],[138,18,137],[152,11,135],
        [70,-1,165],[24,-29,179]],1.6,9,2)
      plate(s,ice,[[36,-37,179],[97,-19,167],[123,-17,161],[81,-29,173],[41,-43,180]],1,3,1,light)
      // A punched vent stack sits below the deltoid seam.
      for (let j=0;j<3;j++) {
        const x=122+14*j, z=168-10*j
        plate(s,ink,[[x,-86,z],[x+18,-60,z-5],[x+25,-60,z-8],[x+7,-88,z-2]],1,6,1,matte)
      }
      plate(s,steel,[[31,-124,161],[97,-131,150],[160,-120,138],[135,-133,138],[58,-141,148]],2,6,1,polish)
      disc(ink,5,4,39*s,-86,181,'z',matte,10)
      disc(steel,3,5,39*s,-86,181,'z',polish,6)
      // Split rear spine and shoulder blade housings.
      plate(s,carbon,[[16,10,-143],[161,2,-116],[205,-75,-107],[165,-147,-112],[43,-214,-129]],4,18,4)
      rod(iron,14,[99*s,-179,-94],[68*s,-402,-74])
    }
    plate(1,ink,[[0,-16,160],[24,-46,165],[16,-114,170],[0,-147,143],[-16,-114,170],[-24,-46,165]],3,16,5)
    for(let i=0;i<3;i++) {
      const w=17-3*i,y=-57-i*13
      plate(1,ice,[[-w,y,178],[0,y-5,181],[w,y,178],[w-1,y-5,178],[0,y-11,181],[-w+1,y-5,178]],.5,3,0,light)
    }
    for(let i=0;i<6;i++) box(carbon,41,27,31,0,-65-i*56,-114+i*4,6)
  })

  const hips = part('Trunks',()=>{
    body(navy,[[14,136,98],[-43,146,113],[-91,168,119,-5],[-158,176,115,-12],[-189,162,99,-13]],.63,20,matte)
    body(ink,[[18,141,103],[12,151,111],[-48,158,116],[-60,153,112]],.67,20,matte)
    body(steel,[[12,153,112],[6,153,112]],.68)
    body(cobalt,[[-43,159,118],[-53,158,116]],.64)
    for (const s of sides) {
      plate(s,cobalt,[[22,-60,117],[118,-54,93],[155,-75,64],[175,-162,56],[116,-191,96],[58,-181,111]],3,25,9)
      plate(s,navy,[[38,-65,127],[99,-57,114],[129,-99,105],[98,-162,121],[70,-165,119]],3,10,4)
      plate(s,silver,[[122,-62,94],[137,-76,91],[161,-162,79],[150,-167,87]],1.5,5,1)
      for(let j=0;j<3;j++) box(iron,7,32,8,s*(76+j*13),-18,112-j*3,1,0,s*.2)
    }
    plate(1,steel,[[-57,13,121],[57,13,121],[65,-16,120],[42,-59,120],[-42,-59,120],[-65,-16,120]],4,18,6)
    plate(1,ink,[[-49,7,132],[49,7,132],[56,-16,132],[35,-50,133],[-35,-50,133],[-56,-16,132]],2,7,3)
    // Rising sun insignia in the belt.
    disc(cobalt,22,5,0,-20,138,'z',metal,20)
    for (let i=0;i<3;i++) box(silver,50-i*9,4,4,0,-20-i*8,143)
  })

  const upper = sides.map(s=>part('Upper arm',()=>{
    // The shoulder cap overlaps its bearing through a full arm swing.
    body(seal,[[91,51,62],[49,92,90],[0,98,98],[-90,76,76],[-158,65,62],[-312,53,56]],.9,20,matte)
    body(cobalt,[[132,36,43,-8,s*2],[119,68,67,-8,s*2],[82,94,89,-6,s*7],
      [32,111,95,-4,s*9],[-16,117,102,-5,s*11],[-79,109,98,-6,s*12],[-96,99,87,-4,s*10]],.87)
    body(iron,[[-78,111,100,-6,s*12],[-88,110,96,-6,s*12],[-97,100,90,-5,s*12]],.87)
    plate(s,navy,[[-70,51,74],[-7,90,86],[56,67,87],[96,17,81],[89,-66,76],[17,-92,103],[-59,-68,91]],4,15,22)
    plate(s,blue,[[-66,50,89],[-6,87,97],[50,63,110],[76,24,113],[71,-14,119],[-19,16,123]],3,10,9)
    plate(s,carbon,[[-54,23,114],[25,-1,129],[82,-17,110],[78,-62,92],[5,-83,107],[-49,-64,100]],3,12,7)
    plate(s,ice,[[-25,9,131],[28,-7,140],[71,-20,125],[54,-23,130],[-25,2,134]],1,7,0,light)
    for(let j=0;j<3;j++) box(steel,9,20,5,s*(9+j*16),-40,118-j*2,1,-s*.35,s*.18)
    disc(ink,54,20,116*s,-8,-13,'x',matte)
    disc(steel,46,18,120*s,-8,-13,'x')
    disc(navy,36,15,125*s,-8,-13,'x')
    disc(iron,21,18,126*s,-8,-13,'x',polish,8)
    body(ink,[[-92,77,77],[-105,79,79],[-118,78,77]],.86,16)
    body(iron,[[-110,76,78],[-157,84,84],[-226,78,75],[-264,64,64]],.86,16)
    body(navy,[[-235,77,76],[-245,76,73],[-253,70,69]],.86,16)
    plate(s,carbon,[[-59,-134,72],[-25,-111,88],[39,-125,90],[68,-171,68],[37,-252,72],[-18,-274,75],[-58,-217,72]],4,13,21)
    plate(s,iron,[[-36,-135,101],[-7,-124,104],[13,-155,113],[1,-230,105],[-27,-250,97]],2,8,4)
    rod(cobalt,16,[80*s,-96,-25],[61*s,-264,-20])
    rod(steel,11,[61*s,-223,-20],[45*s,-309,-14],polish)
    disc(carbon,64,26,0,-275,0)
  }))

  const fore = sides.map(s=>part('Forearm',()=>{
    disc(ink,67,130,0,0,0,'x',matte)
    disc(iron,58,18,65*s,0,0,'x')
    disc(navy,47,14,72*s,0,0,'x')
    disc(steel,31,9,78*s,0,0,'x',polish)
    disc(ink,19,10,80*s,0,0,'x',matte,8)
    body(carbon,[[-25,69,67],[-66,85,83],[-118,83,78],[-222,62,58],[-294,52,50]],.77,16)
    body(iron,[[-58,82,82],[-69,88,87],[-86,89,87],[-95,83,83]],.7,16)
    plate(s,cobalt,[[-57,-80,78],[21,-71,91],[73,-95,65],[58,-183,61],[14,-235,63],[-52,-209,55]],3,12,10)
    plate(s,navy,[[-37,-96,91],[28,-93,93],[40,-123,91],[18,-190,86],[-13,-213,74]],2,8,4)
    plate(s,steel,[[52,-107,81],[68,-99,70],[49,-192,63],[35,-201,71]],1.3,5,2)
    box(ice,8,68,6,0,-133,99,0,0,0,light)
    disc(ink,67,35,0,-238,0,'y',matte)
    disc(iron,62,14,0,-260,0)
  }))

  const legs = sides.map(s=>part('Leg',()=>{
    body(rubber,[[63,77,81],[-31,88,94],[-151,85,87],[-347,64,64],[-459,66,70]],.82,16,matte)
    body(navy,[[44,89,98],[-52,99,111],[-141,104,117],[-173,103,112]],.68,16)
    body(cobalt,[[-150,106,118],[-166,105,117],[-177,101,113]],.71,16)
    plate(s,steel,[[60,8,89],[77,-6,72],[94,-145,77],[75,-149,96]],3,9,4)
    plate(s,iron,[[-62,-180,67],[28,-165,95],[77,-182,57],[67,-320,44],[17,-373,73],[-54,-331,57]],4,16,16)
    plate(s,carbon,[[-49,-183,90],[17,-178,105],[53,-200,89],[33,-314,91],[-8,-347,94],[-41,-299,88]],3,14,9)
    disc(ink,68,143,0,-429,6,'x',matte)
    disc(steel,48,20,70*s,-429,6,'x')
    plate(s,navy,[[-62,-395,76],[11,-369,86],[66,-400,74],[48,-477,76],[-11,-496,89],[-58,-464,73]],4,18,20)
    plate(s,cobalt,[[-48,-402,90],[8,-383,107],[56,-407,90],[34,-445,108],[-38,-452,103]],3,8,8)
    body(carbon,[[-474,58,62],[-520,76,77,-6],[-606,72,75,-13],[-756,48,49,-6]],.87,16)
    plate(s,iron,[[-44,-485,58],[20,-488,76],[53,-552,57],[23,-721,47],[-25,-699,52]],3,10,8)
    plate(s,navy,[[-29,-501,74],[13,-501,83],[25,-556,80],[3,-684,67]],2,7,3)
    // A high ankle boot with a forward toe box, two-piece sole and laces.
    body(ink,[[-686,57,64,-5],[-738,73,77,-3],[-801,78,99,12],
      [-831,84,139,54],[-854,87,149,62],[-896,88,151,64]],.64,20,matte)
    body(navy,[[-871,86,146,64],[-887,91,155,64],[-911,91,156,64]],.6)
    body(rubber,[[-905,92,156,64],[-920,90,153,64]],.6,20,matte)
    plate(s,cobalt,[[-74,-876,162],[-67,-833,137],[-27,-811,144],[50,-816,144],[77,-863,164],[51,-883,204],[-34,-884,212]],3,31,28)
    for(let i=0;i<5;i++) box(steel,68,6,9,0,-749-14*i,85+i*12,0,s*(i%2?.09:-.09))
  }))

  root.updateMatrixWorld()
  return {root,head,neck,torso,hips,upper,fore,legs,eyes}
}
