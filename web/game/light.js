import * as T from './three.js'

// Light banks reflected in the curved carbon shell, leather and trim.
// These panels are only in the reflection probe, never in the live scene.
function probe(renderer) {
  const room = new T.Scene()
  room.background = new T.Color(.016, .022, .049)
  const card = (x,y,z,w,h,color) => {
    const panel = new T.Mesh(new T.PlaneGeometry(w,h), new T.MeshBasicMaterial({color}))
    panel.position.set(x,y,z)
    panel.lookAt(0,0,0)
    room.add(panel)
  }
  const rgb = (r,g,b) => new T.Color(r,g,b)
  card(0,6,0,7,4,rgb(4,5,8))
  card(-3,5,3,4,1,rgb(8,8,9))
  card(3,2,4,2,5,rgb(1,2.5,5))
  card(0,1,5,4,.24,rgb(2,2.4,3))
  for (const s of [-1,1]) {
    card(5*s,1,-1,1,8,s<0 ? rgb(9,.3,.16) : rgb(.12,2.3,11))
    card(4*s,3,-3,1,4,rgb(6,7,9))
    for(let i=0;i<3;i++) card(2*s,4+i*.52,-5,4,.18,rgb(10,10,12))
  }
  card(0,-4,-1,9,7,rgb(.075,.084,.17))
  const baker = new T.PMREMGenerator(renderer)
  const texture = baker.fromScene(room, .025, .1, 50, {size:128}).texture
  baker.dispose()
  for (const mesh of room.children) {
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
  return texture
}

export function lightRig(scene,renderer,software=false) {
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.11
  scene.background = new T.Color(0x040710)
  scene.fog = new T.FogExp2(0x060c1b,.042)
  if (!software) scene.environment = probe(renderer)
  scene.environmentIntensity = .58
  const sun = (x,y,z,color,intensity) => {
    const light = new T.DirectionalLight(color,intensity)
    light.position.set(x,y,z)
    scene.add(light)
    return light
  }
  sun(-2,5,4,0xf6faff,1.92)
  sun(-4,1,-3,0xff2d14,4.2)
  sun(4,2,-3,0x2da8ff,5.35)
  scene.add(new T.HemisphereLight(0xaccbff,0x604253,.38))
}
