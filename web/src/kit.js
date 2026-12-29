// Rendering kit: pixel textures, box builder and one-off light baking.
// Lighting is worked out once per scene on the CPU and stored in vertex colours,
// so a whole environment draws in one call with no live lights or shadow maps.
import * as THREE from 'three';

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const lin = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

// ---------------------------------------------------------------- groups
// Brightness channels the page can change per frame without touching geometry.
export const G = {
  ON: 0,
  SIGN: 1,
  SIGN2: 2,
  WARM: 3,
  WIN: 4,
  TANK: 10,
  ALERT: 18,
  BLINK: 19,
  SCREEN: 20,
  LANTERN: 21,
  STATUS: 24,
  TOWN: 25,
  COUNT: 26,
  DESK: 40, // 40 and up take a whole colour instead of a brightness: one per desk,
  PLACE: 45, // and then one per place, in the order of PLACES
};
export const DESKS = 5;
export const COLOURS = DESKS + 3;

// ---------------------------------------------------------------- textures
const S = 32; // 32 px tiles covering 2 world units
const painters = {
  plain(p, r) {
    p.noise(212, 12);
    p.specks(14, 180);
  },
  concrete(p, r) {
    p.noise(200, 14);
    p.specks(26, 165);
    p.rect(0, 0, 32, 1, 130);
    p.rect(0, 0, 1, 32, 140);
    p.rect(0, 1, 32, 1, 228);
    for (let i = 0; i < 5; i++) p.rect((r() * 32) | 0, (r() * 20) | 0, 1, 4 + ((r() * 9) | 0), 168);
  },
  brick(p, r) {
    p.noise(95, 8);
    for (let y = 0; y < 8; y++)
      for (let x = -1; x < 4; x++) {
        const v = 165 + r() * 70;
        p.rect(x * 8 + (y % 2) * 4 + 1, y * 4 + 1, 7, 3, v);
        p.rect(x * 8 + (y % 2) * 4 + 1, y * 4 + 1, 7, 1, v + 18);
      }
  },
  panel(p, r) {
    p.noise(190, 8);
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const v = 178 + r() * 34;
        p.rect(x * 16, y * 16, 16, 16, 105);
        p.rect(x * 16 + 1, y * 16 + 1, 14, 14, v);
        p.rect(x * 16 + 1, y * 16 + 1, 14, 1, v + 34);
        for (const [a, b] of [
          [2, 3],
          [13, 3],
          [2, 13],
          [13, 13],
        ])
          p.rect(x * 16 + a, y * 16 + b, 1, 1, 120);
      }
    for (let i = 0; i < 4; i++) p.rect((r() * 30) | 0, (r() * 26) | 0, 1, 3 + ((r() * 4) | 0), 140);
  },
  corr(p) {
    for (let x = 0; x < 32; x++) p.rect(x, 0, 1, 32, [235, 208, 150, 188][x % 4]);
    p.specks(20, 130);
  },
  shutter(p) {
    for (let y = 0; y < 32; y++) p.rect(0, y, 32, 1, [230, 205, 175, 120][y % 4]);
    p.specks(12, 140);
  },
  asphalt(p) {
    p.noise(150, 34);
    p.specks(30, 100);
    p.specks(14, 210);
  },
  paver(p, r) {
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const v = 168 + r() * 50;
        p.rect(x * 16, y * 16, 16, 16, 95);
        p.rect(x * 16 + 1, y * 16 + 1, 15, 15, v);
        for (let i = 0; i < 16; i++) p.rect(x * 16 + 1 + r() * 14, y * 16 + 1 + r() * 14, 1, 1, v - 26);
      }
  },
  plank(p, r) {
    for (let y = 0; y < 4; y++) {
      const v = 165 + r() * 60;
      p.rect(0, y * 8, 32, 8, v);
      p.rect(0, y * 8, 32, 1, 92);
      p.rect(0, y * 8 + 1, 32, 1, v + 22);
      for (let i = 0; i < 5; i++) p.rect(r() * 26, y * 8 + 2 + r() * 5, 3 + r() * 7, 1, v - 28);
      p.rect((r() * 30) | 0, y * 8, 1, 8, 110);
    }
  },
  tile(p, r) {
    p.noise(95, 6);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const v = 170 + r() * 62;
        p.rect(x * 8 + 1, y * 8 + 1, 7, 7, v);
        p.rect(x * 8 + 1, y * 8 + 1, 7, 1, v + 24);
      }
  },
  grate(p) {
    p.noise(180, 10);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) p.rect(x * 8 + 1, y * 4 + 1, 6, 2, 45);
  },
  stripe(p) {
    for (let x = 0; x < 4; x++) p.rect(x * 8, 0, 8, 32, x % 2 ? 235 : 78);
    p.specks(18, 150);
  },
  hazard(p) {
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) p.rect(x, y, 1, 1, ((x + y) >> 3) % 2 ? 235 : 40);
  },
  tech(p, r) {
    p.noise(120, 8);
    for (let i = 0; i < 9; i++) {
      const y = (r() * 31) | 0;
      const x = (r() * 14) | 0;
      const l = 6 + ((r() * 14) | 0);
      p.rect(x, y, l, 1, 215);
      p.rect(x + l, y - 1, 2, 3, 235);
    }
    p.rect(0, 0, 32, 1, 70);
    p.rect(0, 0, 1, 32, 70);
  },
  glass(p, r) {
    p.noise(205, 4);
    p.rect(0, 0, 32, 1, 90);
    p.rect(0, 0, 1, 32, 90);
    for (let i = 0; i < 10; i++) p.rect(4 + i, 24 - i, 1, 3, 240);
  },
  glow(p) {
    p.noise(246, 6);
  },
};
const texIndex = Object.fromEntries(Object.keys(painters).map((k, i) => [k, i]));

export function buildTextureArray() {
  const names = Object.keys(painters);
  const data = new Uint8Array(S * S * 4 * names.length);
  names.forEach((name, layer) => {
    const r = rng(layer * 77 + 5);
    const put = (x, y, v) => {
      x = ((x | 0) + S) % S;
      y = ((y | 0) + S) % S;
      const o = (layer * S * S + y * S + x) * 4;
      const c = Math.max(0, Math.min(255, v));
      data[o] = data[o + 1] = data[o + 2] = c;
      data[o + 3] = 255;
    };
    const p = {
      rect(x, y, w, h, v) {
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, v);
      },
      noise(v, a) {
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) put(x, y, v + (r() - 0.5) * 2 * a);
      },
      specks(n, v) {
        for (let i = 0; i < n; i++) p.rect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2, v);
      },
    };
    painters[name](p, r);
  });
  const t = new THREE.DataArrayTexture(data, S, S, names.length);
  t.format = THREE.RGBAFormat;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- occupancy grid
export class Grid {
  constructor() {
    this.c = 0.25;
    this.min = [-12, -1, -12];
    this.n = [96, 72, 96];
    this.d = new Uint8Array(this.n[0] * this.n[1] * this.n[2]);
  }
  idx(x, y, z) {
    const i = Math.floor((x - this.min[0]) / this.c);
    const j = Math.floor((y - this.min[1]) / this.c);
    const k = Math.floor((z - this.min[2]) / this.c);
    if (i < 0 || j < 0 || k < 0 || i >= this.n[0] || j >= this.n[1] || k >= this.n[2]) return -1;
    return (k * this.n[1] + j) * this.n[0] + i;
  }
  mark(m, w, h, d) {
    const v = new THREE.Vector3();
    const st = 0.2;
    const a = Math.max(1, Math.ceil(w / st));
    const b = Math.max(1, Math.ceil(h / st));
    const c = Math.max(1, Math.ceil(d / st));
    for (let i = 0; i < a; i++)
      for (let j = 0; j < b; j++)
        for (let k = 0; k < c; k++) {
          v.set(((i + 0.5) / a - 0.5) * w, ((j + 0.5) / b - 0.5) * h, ((k + 0.5) / c - 0.5) * d).applyMatrix4(m);
          const q = this.idx(v.x, v.y, v.z);
          if (q >= 0) this.d[q] = 1;
        }
  }
  // 1 when the segment is clear. Skips a little at both ends so surfaces do not shadow themselves.
  clear(ax, ay, az, bx, by, bz, skipA, skipB) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const st = 0.22;
    for (let t = skipA; t < len - skipB; t += st) {
      const f = t / len;
      const q = this.idx(ax + dx * f, ay + dy * f, az + dz * f);
      if (q >= 0 && this.d[q]) return 0;
    }
    return 1;
  }
}

const HEMI = (() => {
  const out = [];
  for (let i = 0; i < 14; i++) {
    const y = 1 - (i + 0.5) / 14;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
})();

// ---------------------------------------------------------------- builder
const FACES = [
  // normal, u axis, v axis
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
];

export class Builder {
  constructor({ cell = 0.5, grid = null, uvScale = 0.5 } = {}) {
    this.cell = cell;
    this.grid = grid;
    this.uvScale = uvScale;
    this.p = [];
    this.n = [];
    this.uv = [];
    this.layer = [];
    this.tint = [];
    this.emit = [];
    this.quads = [];
    this.lights = [];
    this.lift = 0; // added to every y, for raising whole floors
  }

  // x,z centre and y base, sizes w,h,d. rot is an euler triple about the box centre.
  box(x, y, z, w, h, d, o = {}) {
    y += this.lift;
    const m = new THREE.Matrix4();
    const rot = o.rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...o.rot)) : new THREE.Quaternion();
    m.compose(new THREE.Vector3(x, y + h / 2, z), rot, new THREE.Vector3(1, 1, 1));
    return this.boxM(m, w, h, d, o, [x, y, z]);
  }

  boxM(m, w, h, d, o = {}, org = [0, 0, 0]) {
    const cell = o.cell ?? this.cell;
    const tint = lin(o.tint ?? '#ffffff');
    const layer = texIndex[o.tex ?? 'plain'];
    if (layer === undefined) throw new Error('unknown texture ' + o.tex);
    const k = o.emit ?? 0;
    const e = lin(o.glow ?? o.tint ?? '#ffffff');
    const g = o.group ?? 0;
    const size = [w, h, d];
    const v = new THREE.Vector3();
    const nn = new THREE.Vector3();
    const rotOnly = new THREE.Matrix3().setFromMatrix4(m);
    FACES.forEach(([n, u, vv], f) => {
      if (f === 3 && !o.bottom) return;
      if (o.skip && o.skip.includes(f)) return;
      const ax = n.findIndex((c) => c !== 0);
      const ua = u.findIndex((c) => c !== 0);
      const va = vv.findIndex((c) => c !== 0);
      const lu = size[ua];
      const lv = size[va];
      const nu = k && !o.lit ? 1 : Math.max(1, Math.ceil(lu / cell - 0.01));
      const nv = k && !o.lit ? 1 : Math.max(1, Math.ceil(lv / cell - 0.01));
      const base = this.p.length / 3;
      nn.set(...n)
        .applyMatrix3(rotOnly)
        .normalize();
      for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
          const c = [0, 0, 0];
          c[ax] = (n[ax] * size[ax]) / 2;
          c[ua] = u[ua] * (i / nu - 0.5) * lu;
          c[va] = vv[va] * (j / nv - 0.5) * lv;
          v.set(...c).applyMatrix4(m);
          this.p.push(v.x, v.y, v.z);
          this.n.push(nn.x, nn.y, nn.z);
          const us = o.uvScale ?? this.uvScale;
          const uo = o.fit ? 0 : (org[ua] ?? 0) * u[ua];
          const vo = o.fit ? 0 : (org[va] ?? 0) * vv[va];
          this.uv.push(((i / nu) * lu + uo) * us, ((j / nv) * lv + vo) * us);
          this.layer.push(layer);
          this.tint.push(...tint);
          this.emit.push(e[0] * k, e[1] * k, e[2] * k, g);
        }
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++) {
          const a = base + j * (nu + 1) + i;
          this.quads.push(a, a + 1, a + nu + 2, a + nu + 1);
        }
    });
    if (this.grid && !o.ghost && !(k && !o.solid) && Math.min(w, h, d) > 0.09) this.grid.mark(m, w, h, d);
    return this;
  }

  // Upright prism made of flat sides plus a cap.
  cyl(x, y, z, r, h, sides, o = {}) {
    const s = 2 * r * Math.tan(Math.PI / sides);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      this.box(x + Math.cos(a) * r * 0.5, y, z + Math.sin(a) * r * 0.5, r, h, s, {
        ...o,
        rot: [0, -a, 0],
        skip: [1, 4, 5],
        ghost: true,
      });
    }
    if (this.grid && !o.ghost && !o.emit)
      this.grid.mark(new THREE.Matrix4().makeTranslation(x, y + this.lift + h / 2, z), r * 1.6, h, r * 1.6);
    return this;
  }

  beam(a, b, t, o = {}) {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    A.y += this.lift;
    B.y += this.lift;
    const dir = B.clone().sub(A);
    const len = dir.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
    const m = new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    return this.boxM(m, len, t, t, { bottom: true, ghost: true, fit: true, ...o });
  }

  cable(a, b, sag, o = {}) {
    const n = o.n ?? 7;
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const q = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * f);
      q[1] -= Math.sin(f * Math.PI) * sag;
      this.beam(prev, q, o.t ?? 0.05, { tint: '#1a1626', cell: 9, ...o });
      prev = q;
    }
    return this;
  }

  light(x, y, z, color, power, radius, o = {}) {
    this.lights.push({
      x,
      y: y + this.lift,
      z,
      c: lin(color),
      k: power,
      r: radius,
      stat: !!o.stat,
      soft: o.soft ?? 0.3,
    });
    return this;
  }

  // world: { grid, lights, sky, ground, matrix }
  mesh(material, world) {
    const { grid, lights, matrix } = world;
    const sky = lin(world.sky ?? '#4a3f8f');
    const gnd = lin(world.ground ?? '#5a2a55');
    const sk = world.skyPower ?? 0.32;
    const N = this.p.length / 3;
    const lit = new Float32Array(N * 3);
    const stat = new Float32Array(N * 3);
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    const OFF = [
      [0.5, 0.2, -0.4],
      [-0.5, 0.3, 0.4],
      [0.3, -0.5, 0.5],
    ];
    for (let i = 0; i < N; i++) {
      v.fromArray(this.p, i * 3);
      n.fromArray(this.n, i * 3);
      if (matrix) {
        v.applyMatrix4(matrix);
        n.applyMatrix3(nm).normalize();
      }
      const px = v.x + n.x * 0.16;
      const py = v.y + n.y * 0.16;
      const pz = v.z + n.z * 0.16;
      let occ = 0;
      let cnt = 0;
      for (const h of HEMI) {
        let dx = h[0];
        let dy = h[1];
        let dz = h[2];
        const dot = dx * n.x + dy * n.y + dz * n.z;
        if (n.y < 0.9) {
          // turn the up-facing set towards the normal
          if (dot < 0) {
            dx -= 2 * dot * n.x;
            dy -= 2 * dot * n.y;
            dz -= 2 * dot * n.z;
          }
        }
        cnt++;
        occ += grid.clear(px, py, pz, px + dx * 1.9, py + dy * 1.9, pz + dz * 1.9, 0.2, 0);
      }
      const ao = 0.18 + 0.82 * (occ / cnt);
      const up = n.y * 0.5 + 0.5;
      let r = (gnd[0] + (sky[0] - gnd[0]) * up) * sk * ao;
      let g = (gnd[1] + (sky[1] - gnd[1]) * up) * sk * ao;
      let b = (gnd[2] + (sky[2] - gnd[2]) * up) * sk * ao;
      let st = 0;
      for (const L of lights) {
        const dx = L.x - v.x;
        const dy = L.y - v.y;
        const dz = L.z - v.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > L.r * L.r) continue;
        const d = Math.sqrt(d2) + 1e-4;
        const nl = (dx * n.x + dy * n.y + dz * n.z) / d;
        const wrap = Math.max(0, nl * 0.82 + 0.18);
        if (wrap <= 0) continue;
        let win = 1 - (d2 * d2) / L.r ** 4;
        win *= win;
        let vis = 0;
        for (const o of OFF)
          vis += grid.clear(px, py, pz, L.x + o[0] * L.soft, L.y + o[1] * L.soft, L.z + o[2] * L.soft, 0.12, 0.45);
        const e = (L.k * wrap * win * (vis / 3)) / (0.6 + d2 * 0.35);
        if (L.stat) st += e;
        else {
          r += L.c[0] * e;
          g += L.c[1] * e;
          b += L.c[2] * e;
        }
      }
      const T = this.tint;
      const q = i * 3;
      lit[q] = r * T[q];
      lit[q + 1] = g * T[q + 1];
      lit[q + 2] = b * T[q + 2];
      stat[q] = st * T[q];
      stat[q + 1] = st * T[q + 1];
      stat[q + 2] = st * T[q + 2];
    }
    const Q = this.quads;
    const ix = new Uint32Array((Q.length / 4) * 6);
    const lum = (i) => lit[i * 3] + lit[i * 3 + 1] + lit[i * 3 + 2];
    for (let i = 0, o = 0; i < Q.length; i += 4, o += 6) {
      const [a, b, c, d] = [Q[i], Q[i + 1], Q[i + 2], Q[i + 3]];
      if (Math.abs(lum(a) - lum(c)) <= Math.abs(lum(b) - lum(d))) ix.set([a, b, c, a, c, d], o);
      else ix.set([a, b, d, b, c, d], o);
    }
    const geo = new THREE.BufferGeometry();
    const at = (k, a, s) =>
      geo.setAttribute(k, new THREE.BufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), s));
    at('position', this.p, 3);
    at('uv', this.uv, 2);
    at('aLayer', this.layer, 1);
    at('aLit', lit, 3);
    at('aStat', stat, 3);
    at('aEmit', this.emit, 4);
    geo.setIndex(new THREE.BufferAttribute(ix, 1));
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    return mesh;
  }
}

// ---------------------------------------------------------------- pixel signs
export class Signs {
  constructor(W = 512, H = 512) {
    this.cv = document.createElement('canvas');
    this.cv.width = W;
    this.cv.height = H;
    this.x = this.cv.getContext('2d', { willReadFrequently: true });
    this.W = W;
    this.H = H;
    this.cx = 0;
    this.cy = 0;
    this.row = 0;
    this.p = [];
    this.uv = [];
    this.e = [];
    this.ix = [];
    this.lift = 0;
  }
  // pw,ph in pixels. draw(ctx,w,h) paints the panel. Faces +z before rotation.
  add(x, y, z, w, h, pw, ph, draw, { ry = 0, rx = 0, group = 0, power = 1.6 } = {}) {
    if (this.cx + pw > this.W) {
      this.cx = 0;
      this.cy += this.row + 1;
      this.row = 0;
    }
    if (this.cy + ph > this.H) throw new Error('sign atlas full');
    const c = this.x;
    c.save();
    c.translate(this.cx, this.cy);
    c.beginPath();
    c.rect(0, 0, pw, ph);
    c.clip();
    draw(c, pw, ph);
    c.restore();
    const u0 = this.cx / this.W;
    const u1 = (this.cx + pw) / this.W;
    const v1 = 1 - this.cy / this.H;
    const v0 = 1 - (this.cy + ph) / this.H;
    this.cx += pw + 1;
    this.row = Math.max(this.row, ph);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y + this.lift, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    const b = this.p.length / 3;
    const v = new THREE.Vector3();
    for (const [a, q, u, t] of [
      [-1, -1, u0, v0],
      [1, -1, u1, v0],
      [1, 1, u1, v1],
      [-1, 1, u0, v1],
    ]) {
      v.set((a * w) / 2, (q * h) / 2, 0).applyMatrix4(m);
      this.p.push(v.x, v.y, v.z);
      this.uv.push(u, t);
      this.e.push(power, group);
    }
    this.ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
    return this;
  }
  mesh(makeMaterial) {
    const im = this.x.getImageData(0, 0, this.W, this.H); // hard edges, no blurred glyphs
    for (let i = 3; i < im.data.length; i += 4) im.data[i] = im.data[i] > 105 ? 255 : 0;
    this.x.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(this.cv);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aE', new THREE.Float32BufferAttribute(this.e, 2));
    g.setIndex(this.ix);
    const me = new THREE.Mesh(g, makeMaterial(t));
    me.frustumCulled = false;
    return me;
  }
}

// Drawn by hand, so the name on the sign looks the same on every machine.
const LETTERS = {
  C: '.###.#...##....#....#....#...#.###.',
  H: '#...##...##...#######...##...##...#',
  R: '####.#...##...#####.#.#..#..#.#...#',
  O: '.###.#...##...##...##...##...#.###.',
  M: '#...###.###.#.##.#.##...##...##...#',
  E: '######....#....####.#....#....#####',
  '&': '.##..#..#.#.#...#...#.#.##..#..##.#',
  T: '#####..#....#....#....#....#....#..',
  N: '#...###..##.#.##..###...##...##...#',
  I: '.###...#....#....#....#....#...###.',
  F: '######....#....####.#....#....#....',
  X: '#...##...#.#.#...#...#.#.#...##...#',
  S: '.#####....#.....###.....#....#####.',
  B: '####.#...##...#####.#...##...#####.',
  P: '####.#...##...#####.#....#....#....',
  D: '####.#...##...##...##...##...#####.',
  A: '.###.#...##...#######...##...##...#',
};
const JP = '"Hiragino Kaku Gothic ProN","Hiragino Sans","Yu Gothic","Noto Sans CJK JP","Noto Sans JP",sans-serif';
export const ink = {
  text(c, s, x, y, size, color, weight = 700) {
    c.font = `${weight} ${size}px ${JP}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(s, x, y);
  },
  /** Top to bottom, where the long-vowel mark is drawn upright. */
  vertical(c, s, x, y, size, step, color) {
    [...s].forEach((ch, i) => {
      if (ch === 'ー') {
        c.fillStyle = color;
        c.fillRect(
          Math.round(x - size * 0.06),
          Math.round(y + i * step - size * 0.4),
          Math.max(2, Math.round(size * 0.12)),
          Math.round(size * 0.8),
        );
      } else ink.text(c, ch, x, y + i * step, size, color, 800);
    });
  },
  /** One hand-drawn letter, five by seven dots of size s. */
  letter(c, ch, x, y, s, color) {
    c.fillStyle = color;
    [...LETTERS[ch]].forEach((dot, i) => {
      if (dot === '#') c.fillRect(x + (i % 5) * s, y + Math.floor(i / 5) * s, s, s);
    });
  },
  /** Words in those letters, centred on x. A list of colours gives each word its own. */
  words(c, s, x, y, k, color) {
    const wide = (ch) => (ch === ' ' ? 3 : ch === "'" ? 1 : 5);
    let at = Math.round(x - ([...s].reduce((n, ch) => n + wide(ch) + 1, -1) * k) / 2);
    let word = 0;
    for (const ch of s) {
      const col = Array.isArray(color) ? color[word % color.length] : color;
      if (ch === ' ') word++;
      else if (ch === "'") {
        c.fillStyle = col;
        c.fillRect(at, y, k, k * 2);
      } else ink.letter(c, ch, at, y, k, col);
      at += (wide(ch) + 1) * k;
    }
  },
  frame(c, w, h, color, t = 1) {
    c.fillStyle = color;
    c.fillRect(0, 0, w, t);
    c.fillRect(0, h - t, w, t);
    c.fillRect(0, 0, t, h);
    c.fillRect(w - t, 0, t, h);
  },
  bits(c, rows, x, y, s, color) {
    c.fillStyle = color;
    rows.forEach((r, j) =>
      [...r].forEach((b, i) => {
        if (b === '#') c.fillRect(x + i * s, y + j * s, s, s);
      }),
    );
  },
};

export const ICON = {
  cocktail: [
    '##########',
    '.#......#.',
    '..######..',
    '...####...',
    '....##....',
    '....##....',
    '....##....',
    '....##....',
    '..######..',
  ],
  ramen: [
    '.......#.#',
    '......#.#.',
    '.....#.#..',
    '....#.#...',
    '##########',
    '##########',
    '.########.',
    '.########.',
    '..######..',
    '...####...',
  ],
  sushi: [
    '..........',
    '..######..',
    '.########.',
    '.###..###.',
    '##########',
    '..........',
    '.########.',
    '.########.',
    '..........',
    '##########',
  ],
  bang: ['...##...', '...##...', '...##...', '...##...', '...##...', '........', '...##...', '...##...'],
  pause: ['........', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '........'],
  cross: ['##....##', '###..###', '.######.', '..####..', '..####..', '.######.', '###..###', '##....##'],
  check: ['........', '.......#', '......##', '#....##.', '##..##..', '.####...', '..##....', '........'],
  code: ['........', '..#...#.', '.#..#..#', '#...#...', '#..#....', '.#.#...#', '..#...#.', '........'],
  rest: ['####....', '..#.....', '.#......', '####.###', '.......#', '......#.', '.....###', '........'],
};
