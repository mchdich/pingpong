import * as T from './three.js'

// Software WebGL pays the cost of the full lighting equation on the CPU
// for every fragment. Shade the same moving 3D meshes once per vertex
// there, retaining the two corner lights, key light and metal highlights.
const vertexShader = `
  uniform vec3 base;
  uniform float metal;
  uniform vec3 glow;
  uniform float gloss;
  varying vec3 diffuse, spec;
  varying vec2 st;
  void main(){
    vec4 v = modelViewMatrix*vec4(position,1.);
    vec3 n = normalize(normalMatrix*normal);
    vec3 eye = normalize(-v.xyz);
    float rim = 1.-clamp(dot(n,eye),0.,1.);
    vec3 key = vec3(-.356,.79,.499);
    vec3 a = vec3(1.,.025,.027), b = vec3(.035,.41,1.);
    vec3 edge = mix(a,b,smoothstep(-.32,.32,n.x));
    float l = max(0.,dot(n,key));
    vec3 albedo = base;
    #ifdef USE_COLOR
      albedo *= color;
    #endif
    diffuse = albedo*(vec3(.26,.31,.46)+l*1.32+edge*rim);
    float h = max(dot(normalize(eye+key),n),0.);
    h *= h; h *= h; h *= h; h *= h;
    float highlight = h*h;
    spec = vec3(highlight*(.24+.46*metal)+.028*h)*gloss;
    spec += edge*rim*rim*(.63+.55*metal);
    spec += glow;
    st = uv;
    gl_Position = projectionMatrix*v;
  }
`
const fragmentShader = `
  varying vec3 diffuse, spec;
  varying vec2 st;
  #ifdef LEATHER
    uniform sampler2D leather;
  #endif
  void main(){
    vec3 color = diffuse;
    #ifdef LEATHER
      color *= texture2D(leather,st).rgb;
    #endif
    gl_FragColor = vec4(sqrt(max(color+spec,vec3(0.))),1.);
  }
`

function simple(m) {
  const uniforms={
    base:{value:m.color},
    metal:{value:m.metalness},
    gloss:{value:1.1-m.roughness},
    glow:{value:m.emissive.clone().multiplyScalar(m.emissiveIntensity)}
  }
  if(m.map) uniforms.leather={value:m.map}
  const material=new T.ShaderMaterial({
    vertexColors:m.vertexColors,
    uniforms,defines:m.map?{LEATHER:1}:{},vertexShader,fragmentShader
  })
  if(!m.vertexColors&&!m.map) material.onBeforeRender=()=>{
    uniforms.glow.value.copy(m.emissive).multiplyScalar(m.emissiveIntensity)
  }
  return material
}

export function simplify(...groups) {
  const cache=new Map()
  for(const group of groups) group.traverse(node=>{
    if(!node.material?.isMeshStandardMaterial) return
    if(!cache.has(node.material)) cache.set(node.material,simple(node.material))
    node.material=cache.get(node.material)
  })
}

export function softwareGL(gl) {
  const info=gl.getExtension('WEBGL_debug_renderer_info')
  const driver=gl.getParameter(info?.UNMASKED_RENDERER_WEBGL||gl.RENDERER)
  return /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(driver)
}
