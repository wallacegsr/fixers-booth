// Shared materials, reflection pass and post effects.
import * as THREE from 'three';
import { G, COLOURS, buildTextureArray, rng, lin } from './kit.js';

export const U = {
  uTex: { value: null },
  uG: { value: new Float32Array(G.COUNT).fill(1) },
  uDesk: { value: Array.from({ length: COLOURS }, () => new THREE.Vector3()) }, // the status colour of each desk and each place
  uStat: { value: new THREE.Vector3() },
  uLit: { value: 1 },
  uTime: { value: 0 },
  uMirror: { value: 0 },
  uRefl: { value: null },
  uRes: { value: new THREE.Vector2(1, 1) },
  uWet: { value: 1 },
  uRain: { value: 1 },
  uClip: { value: 99 }, // hide geometry past this |x|, so trains enter at the edge
  uGloss: { value: 0 }, // even floor reflection for indoor scenes
  uPx: { value: 10 }, // screen pixels per world unit, for point sizes
};
const pick = (...k) => Object.fromEntries(k.map((n) => [n, U[n]]));

const VERT = /* glsl */ `
in float aLayer; in vec3 aLit; in vec3 aStat; in vec4 aEmit;
uniform float uG[${G.COUNT}]; uniform vec3 uDesk[${COLOURS}]; uniform vec3 uStat; uniform float uLit;
out vec2 vUv; flat out float vLayer; out vec3 vLit; out vec3 vEmit; out vec3 vW;
void main(){
  vUv = uv; vLayer = aLayer;
  vLit = aLit * uLit + aStat * uStat;
  int g = int(aEmit.a + .5); vEmit = g >= ${G.DESK} ? aEmit.rgb * uDesk[g - ${G.DESK}] : aEmit.rgb * uG[g];
  vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uTex; uniform float uMirror, uClip;
in vec2 vUv; flat in float vLayer; in vec3 vLit; in vec3 vEmit; in vec3 vW; out vec4 o;
void main(){
  if (abs(vW.x) > uClip || (uMirror > .5 && vW.y > -.01)) discard;
  vec3 t = pow(texture(uTex, vec3(vUv, vLayer)).rgb, vec3(2.2));
  o = vec4(t * vLit + (t * .5 + .5) * vEmit, 1.);
}`;

// Ground: same baked light, plus puddles that sample the mirrored low-res pass.
const GROUND = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uTex; uniform sampler2D uRefl; uniform vec2 uRes;
uniform float uWet, uTime, uRain, uMirror, uGloss;
in vec2 vUv; flat in float vLayer; in vec3 vLit; in vec3 vEmit; in vec3 vW; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){
  if (uMirror > .5) discard;
  vec3 t = pow(texture(uTex, vec3(vUv, vLayer)).rgb, vec3(2.2));
  vec3 c = t * vLit + t * vEmit;
  vec2 q = floor(vW.xz * 8.) / 8.;                      // puddle edges snap to texels
  float m = n(q * .55 + 3.7) * .65 + n(q * 1.7) * .35;
  float pud = step(.56 + (1. - uWet) * .25, m) * step(.3, uWet); // drier ground, smaller puddles
  vec2 cell = floor(vW.xz * 1.3); vec2 f = fract(vW.xz * 1.3) - .5;
  float ph = fract(uTime * .9 + h(cell)); float d = length(floor((f - (vec2(h(cell+3.), h(cell+9.)) - .5) * .5) * 11.) / 11.);
  float ring = smoothstep(.09, .0, abs(d - ph * .4)) * (1. - ph) * uRain;
  vec2 s = gl_FragCoord.xy / uRes;
  vec2 rp = vec2(0., ring * .012 * pud);
  vec3 r = texture(uRefl, s + rp).rgb;
  vec3 rb = (texture(uRefl, s + vec2(0., .012)).rgb + texture(uRefl, s - vec2(0., .018)).rgb + r) / 3.;
  c = mix(c + rb * .10 * uWet, c * .22 + r * .72 + vec3(.03,.04,.08) * ring, pud);
  c += rb * uGloss;
  o = vec4(c, 1.);
}`;

const SIGN_V = /* glsl */ `
in vec2 aE; uniform float uG[${G.COUNT}]; out vec2 vUv; out float vK; out vec3 vW;
void main(){ vUv = uv; vK = aE.x * uG[int(aE.y + .5)]; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w; }`;
const SIGN_F = /* glsl */ `
uniform sampler2D uMap; uniform float uMirror; in vec2 vUv; in float vK; in vec3 vW; out vec4 o;
void main(){ if (uMirror > .5 && vW.y > -.01) discard;
  vec4 c = texture(uMap, vUv); if (c.a < .5) discard; o = vec4(pow(c.rgb, vec3(2.2)) * vK + pow(c.rgb, vec3(2.2)) * .05, 1.); }`;

let base;
let ground;
export function materials() {
  if (!base) {
    U.uTex.value = buildTextureArray();
    base = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: pick('uTex', 'uG', 'uDesk', 'uStat', 'uLit', 'uMirror', 'uClip'),
    });
    ground = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: GROUND,
      uniforms: pick(
        'uTex',
        'uG',
        'uDesk',
        'uStat',
        'uLit',
        'uMirror',
        'uRefl',
        'uRes',
        'uWet',
        'uTime',
        'uRain',
        'uGloss',
      ),
    });
  }
  return { base, ground };
}
export const signMaterial = (map) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SIGN_V,
    fragmentShader: SIGN_F,
    uniforms: { uMap: { value: map }, ...pick('uG', 'uMirror') },
    side: THREE.DoubleSide,
  });

// One small canvas shared by a set of flat panels (terminal screens, faces, status icons).
export class Panel {
  constructor(w, h, { power = 1.5, additive = false } = {}) {
    this.cv = document.createElement('canvas');
    this.cv.width = w;
    this.cv.height = h;
    this.x = this.cv.getContext('2d');
    this.w = w;
    this.h = h;
    this.t = new THREE.CanvasTexture(this.cv);
    this.t.magFilter = THREE.NearestFilter;
    this.t.minFilter = THREE.NearestFilter;
    this.t.generateMipmaps = false;
    this.power = { value: power };
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { uMap: { value: this.t }, uK: this.power, uMirror: U.uMirror },
      vertexShader:
        'out vec2 vUv; out vec3 vW; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader:
        'uniform sampler2D uMap; uniform float uK,uMirror; in vec2 vUv; in vec3 vW; out vec4 o; void main(){ if(uMirror>.5&&vW.y>-.01) discard; vec4 c=texture(uMap,vUv); if(c.a<.5) discard; o=vec4(pow(c.rgb,vec3(2.2))*uK,1.); }',
      side: THREE.DoubleSide,
      transparent: additive,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !additive,
    });
  }
  draw(fn) {
    this.x.clearRect(0, 0, this.w, this.h);
    fn(this.x, this.w, this.h);
    this.t.needsUpdate = true;
  }
  plane(w, h) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.mat);
    m.frustumCulled = false;
    return m;
  }
}

// ---------------------------------------------------------------- effects
export function rain(count, box, seed = 1) {
  const r = rng(seed);
  const p = [];
  const s = [];
  for (let i = 0; i < count; i++) {
    const x = (r() - 0.5) * box[0];
    const z = (r() - 0.5) * box[2];
    const y = r() * box[1];
    const k = 0.7 + r() * 0.6;
    p.push(x, y, z, x, y, z);
    s.push(0, k, 1, k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(s, 2));
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    premultipliedAlpha: true,
    uniforms: { ...pick('uTime', 'uRain', 'uMirror'), uH: { value: box[1] } },
    vertexShader: `in vec2 aS; uniform float uTime,uH; out float vA; void main(){ vec3 p=position; p.y=mod(p.y-uTime*11.*aS.y,uH); p.y+=aS.x*.55*aS.y; p.x+=aS.x*.05; vA=aS.x*.8+.2; gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.); }`,
    fragmentShader:
      'uniform float uRain,uMirror; in float vA; out vec4 o; void main(){ if(uMirror>.5) discard; o=vec4(vec3(.35,.5,.9)*vA*.34*uRain,0.); }',
  });
  const l = new THREE.LineSegments(g, m);
  l.frustumCulled = false;
  return l;
}

export function steam(points, seed = 3) {
  // points: [x,y,z,color,rise]
  const r = rng(seed);
  const p = [];
  const a = [];
  const c = [];
  for (const [x, y, z, col, rise] of points)
    for (let i = 0; i < 9; i++) {
      p.push(x + (r() - 0.5) * 0.25, y, z + (r() - 0.5) * 0.25);
      a.push(i / 9 + r() * 0.05, rise, r());
      c.push(...lin(col));
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(a, 3));
  g.setAttribute('aC', new THREE.Float32BufferAttribute(c, 3));
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    premultipliedAlpha: true,
    uniforms: pick('uTime', 'uPx', 'uMirror'),
    vertexShader: `in vec3 aA; in vec3 aC; uniform float uTime,uPx; out float vA; out vec3 vC; void main(){ float t=fract(aA.x+uTime*.22); vec3 p=position; p.y+=t*aA.y; p.x+=sin(t*4.+aA.z*6.)*.18*t; vA=sin(t*3.14)*.16; vC=aC; gl_PointSize=(.18+t*.6)*uPx; gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.); }`,
    fragmentShader:
      'uniform float uMirror; in float vA; in vec3 vC; out vec4 o; void main(){ if(uMirror>.5) discard; vec2 q=floor(gl_PointCoord*6.)/5.-.5; if(dot(q,q)>.24) discard; o=vec4(vC*vA,0.); }',
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

// Hologram made of small cubes. voxels: [x,y,z,size,colour]. swim bends it along x like a fish.
export function hologram(voxels, { swim = 0, power = 1, group = G.ON } = {}) {
  const geo = new THREE.InstancedBufferGeometry();
  const b = new THREE.BoxGeometry(1, 1, 1);
  geo.index = b.index;
  geo.setAttribute('position', b.attributes.position);
  geo.setAttribute('normal', b.attributes.normal);
  const o = [];
  const c = [];
  for (const [x, y, z, s, col] of voxels) {
    o.push(x, y, z, s);
    c.push(...lin(col));
  }
  geo.setAttribute('aO', new THREE.InstancedBufferAttribute(new Float32Array(o), 4));
  geo.setAttribute('aC', new THREE.InstancedBufferAttribute(new Float32Array(c), 3));
  geo.instanceCount = voxels.length;
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    premultipliedAlpha: true,
    uniforms: { ...pick('uTime', 'uG', 'uMirror'), uK: { value: power }, uSwim: { value: swim } },
    vertexShader: `in vec4 aO; in vec3 aC; uniform float uTime,uSwim; uniform float uG[${G.COUNT}]; out vec3 vC; out vec3 vW; void main(){ vec3 p=position*aO.w+aO.xyz; p.z+=uSwim*sin(aO.x*1.6+uTime*3.)*(.12+max(0.,-aO.x)*.22); vC=aC*(.55+.45*abs(normal.y+normal.x*.5))*uG[${group}]; vec4 w=modelMatrix*vec4(p,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader:
      'uniform float uTime,uK,uMirror; in vec3 vC; in vec3 vW; out vec4 o; void main(){ if(uMirror>.5&&vW.y>-.01) discard; float s=.55+.45*step(.45,fract(abs(vW.y)*7.-uTime*.8)); float band=1.+.8*smoothstep(.93,1.,sin(vW.y*1.3-uTime*1.7)); o=vec4(vC*s*band*uK*.42,0.); }',
  });
  const me = new THREE.Mesh(geo, m);
  me.frustumCulled = false;
  return me;
}

// Soft additive shaft, bright at the top.
export function shaft(x, y, z, r, h, color, power, group = G.ON) {
  const g = new THREE.CylinderGeometry(r * 0.16, r, h, 14, 1, true);
  const c = lin(color);
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    premultipliedAlpha: true,
    side: THREE.DoubleSide,
    uniforms: { ...pick('uG', 'uMirror'), uC: { value: new THREE.Vector3(...c).multiplyScalar(power) } },
    vertexShader:
      'out vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 uC; uniform float uMirror; uniform float uG[${G.COUNT}]; in vec2 vUv; out vec4 o; void main(){ if(uMirror>.5) discard; float a=floor(pow(clamp(vUv.y,0.,1.),2.2)*9.)/9.; o=vec4(uC*a*uG[${group}],0.); }`,
  });
  const me = new THREE.Mesh(g, m);
  me.position.set(x, y - h / 2, z);
  me.frustumCulled = false;
  return me;
}

// ---------------------------------------------------------------- post
const FS = 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.cam = new THREE.Camera();
    this.scene = new THREE.Scene();
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(tri);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    const rt = (samples = 0, near = false) =>
      new THREE.WebGLRenderTarget(4, 4, {
        type: THREE.HalfFloatType,
        samples,
        depthBuffer: samples > 0 || near,
        resolveDepthBuffer: false,
        magFilter: near ? THREE.NearestFilter : THREE.LinearFilter,
        minFilter: near ? THREE.NearestFilter : THREE.LinearFilter,
      });
    this.main = rt(4);
    this.refl = rt(0, true);
    this.a = rt();
    this.b = rt();
    this.c = rt();
    this.d = rt();
    U.uRefl.value = this.refl.texture;
    const mk = (fragmentShader, uniforms) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: FS,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
      });
    this.bright = mk(
      `uniform sampler2D t; uniform vec2 px; in vec2 vUv; out vec4 o; void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec2 q=vec2(i%2,i/2)*2.-1.; c+=min(texture(t,vUv+q*px).rgb,vec3(6.)); } c*=.25; float l=max(c.r,max(c.g,c.b)); o=vec4(c*smoothstep(.55,1.5,l),1.); }`,
      { t: { value: null }, px: { value: new THREE.Vector2() } },
    );
    this.blur = mk(
      `uniform sampler2D t; uniform vec2 d; in vec2 vUv; out vec4 o; void main(){ vec3 c=texture(t,vUv).rgb*.227; c+=(texture(t,vUv+d*1.385).rgb+texture(t,vUv-d*1.385).rgb)*.316; c+=(texture(t,vUv+d*3.231).rgb+texture(t,vUv-d*3.231).rgb)*.0703; o=vec4(c,1.); }`,
      { t: { value: null }, d: { value: new THREE.Vector2() } },
    );
    this.comp = mk(
      `uniform sampler2D t,b1,b2; uniform vec2 uR; uniform float uBloom,uGlitch,uSat,uT; uniform vec3 uHaze; in vec2 vUv; out vec4 o;
      float h(float x){ return fract(sin(x*91.7)*4375.5); }
      void main(){ vec2 u=vUv; float row=floor(u.y*46.); float tk=floor(uT*7.);
        float sl=step(.93,h(row+tk*3.1))*uGlitch; u.x+=(h(row*1.7+tk)-.5)*.05*sl; float ca=.0022*uGlitch;
        vec4 m=texture(t,u); vec3 c=vec3(texture(t,u+vec2(ca,0.)).r,m.g,texture(t,u-vec2(ca,0.)).b);
        vec2 q=(vUv-vec2(.5,.47))*vec2(uR.x/uR.y,1.); float d=length(q);
        vec3 bg=vec3(.0075,.0045,.017)+uHaze*exp(-d*d*4.2)*.075;
        c+=bg*(1.-m.a); c+=(texture(b1,u).rgb*.55+texture(b2,u).rgb*.75)*uBloom;
        float g=dot(c,vec3(.25,.6,.15)); c=mix(vec3(g)*vec3(.72,.86,1.25),c,uSat);
        c*=1.12; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); c*=1.-.28*smoothstep(.45,1.1,d);
        o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),1.); }`,
      {
        t: { value: null },
        b1: { value: null },
        b2: { value: null },
        uR: U.uRes,
        uBloom: { value: 1 },
        uGlitch: { value: 0 },
        uSat: { value: 1 },
        uT: { value: 0 },
        uHaze: { value: new THREE.Vector3(0.5, 0.2, 0.9) },
      },
    );
  }
  /** Smooth edges are the most expensive part of the picture, so there are fewer samples where they add little. */
  size(w, h, samples) {
    if (this.main.samples !== samples) {
      this.main.dispose();
      this.main.samples = samples;
    }
    U.uRes.value.set(w, h);
    this.main.setSize(w, h);
    const s = (t, k) => t.setSize(Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k)));
    s(this.refl, 4);
    s(this.a, 4);
    s(this.b, 4);
    s(this.c, 9);
    s(this.d, 9);
  }
  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }
  render(scene, camera, root, lite) {
    const r = this.r;
    const floor = root.userData.floor;
    if (!lite) {
      // mirror the world through the ground plane at quarter size
      floor.visible = false;
      U.uMirror.value = 1;
      root.scale.y = -1;
      root.updateMatrixWorld(true);
      r.setRenderTarget(this.refl);
      r.clear();
      r.render(scene, camera);
      floor.visible = true;
      U.uMirror.value = 0;
      root.scale.y = 1;
      root.updateMatrixWorld(true);
    }
    r.setRenderTarget(this.main);
    r.clear();
    r.render(scene, camera);
    const bl = (src, dst, horizontal) => {
      this.blur.uniforms.t.value = src.texture;
      this.blur.uniforms.d.value.set(horizontal ? 1 / src.width : 0, horizontal ? 0 : 1 / src.height);
      this.pass(this.blur, dst);
    };
    if (!lite) {
      this.bright.uniforms.t.value = this.main.texture;
      this.bright.uniforms.px.value.set(1 / this.main.width, 1 / this.main.height);
      this.pass(this.bright, this.a);
      bl(this.a, this.b, true);
      bl(this.b, this.a, false);
      bl(this.a, this.d, true);
      bl(this.d, this.c, false);
      bl(this.c, this.d, true);
      bl(this.d, this.c, false);
    }
    const c = this.comp.uniforms;
    c.t.value = this.main.texture;
    c.b1.value = this.a.texture;
    c.b2.value = this.c.texture;
    c.uBloom.value = lite ? 0 : 1;
    this.pass(this.comp, null);
  }
}
