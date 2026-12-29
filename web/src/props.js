// Things that turn up in more than one place.
import { G, ink } from './kit.js';

export const MAG = '#ff2a66';
export const CY = '#22f0e0';
export const VIO = '#8a4dff';
export const AMB = '#ff9a3c';
export const BLU = '#4a80ff';
export const YEL = '#ffe11a';
export const TOP = [0, 1, 3, 4, 5]; // keeps only the upper side of a floor box
export const PALETTE = ['#ffb45e', '#3fd9ff', '#ff6fae', '#b48bff', '#5ef0c8', '#7d8cff'];

/** The base everything stands on, with a rim that glows in the overall status colour. */
export function slab(b, w, d) {
  b.box(0, -0.62, 0, w, 0.6, d, { tint: '#2a2546', tex: 'panel', cell: 1, ghost: true });
  b.box(0, -1.05, 0, w - 0.7, 0.45, d - 0.7, { tint: '#17142a', cell: 2, ghost: true });
  b.box(0, -0.42, d / 2 + 0.01, w, 0.06, 0.03, { tint: CY, emit: 1.1, group: G.STATUS, ghost: true });
  b.box(w / 2 + 0.01, -0.42, 0, 0.03, 0.06, d, { tint: CY, emit: 1.1, group: G.STATUS, ghost: true });
}

/** A lit cable along the floor, in one desk's status colour. */
export function floorCable(b, desk, path) {
  for (let k = 1; k < path.length; k++) {
    const [x0, z0] = path[k - 1];
    const [x1, z1] = path[k];
    b.box((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.abs(x1 - x0) + 0.05, 0.025, Math.abs(z1 - z0) + 0.05, {
      tint: '#0d0a18',
      glow: '#ffffff',
      emit: 0.85,
      group: G.DESK + desk,
      ghost: true,
    });
  }
}

export const P = {
  window(b, x, y, z, w, h, face, group, glow, r, emit = 0.95) {
    // face 'z' or 'x'
    const X = face === 'x';
    const W = (a, d) => (X ? [d, a] : [a, d]);
    const fr = { tint: '#2b2547' };
    const put = (du, dy, dn, wu, hh, dd, o) => {
      const [w2, d2] = W(wu, dd);
      b.box(X ? x + dn : x + du, y + dy, X ? z - du : z + dn, w2, hh, d2, o);
    };
    put(0, 0, 0.02, w, h, 0.06, { tint: '#26304f', tex: 'glass', glow, emit, group, lit: true, cell: 9, solid: true });
    put(0, h, 0.09, w + 0.3, 0.14, 0.26, fr);
    put(0, -0.14, 0.12, w + 0.36, 0.14, 0.34, { tint: '#8d87ad', tex: 'concrete' });
    put(-w / 2 - 0.06, 0, 0.07, 0.12, h, 0.18, fr);
    put(w / 2 + 0.06, 0, 0.07, 0.12, h, 0.18, fr);
    put(w * 0.1, 0, 0.07, 0.07, h, 0.08, fr);
    if (r() < 0.5)
      for (let i = 0; i < 5; i++) put(-w * 0.2, h - 0.14 - i * 0.14, 0.075, w * 0.52, 0.05, 0.04, { tint: '#4b3f66' });
  },
  ac(b, x, y, z, X) {
    const d = X ? [0.45, 0.8] : [0.8, 0.45];
    b.box(x, y, z, d[0], 0.52, d[1], { tint: '#a9b0c8', tex: 'panel' });
    b.box(x + (X ? 0.235 : 0), y + 0.08, z + (X ? 0 : 0.235), X ? 0.02 : 0.36, 0.36, X ? 0.36 : 0.02, {
      tint: '#2a2740',
      tex: 'grate',
    });
  },
  vending(b, s, x, z, col) {
    b.box(x, 0, z, 1.15, 2.1, 0.8, { tint: col, tex: 'panel' });
    s.add(
      x,
      1.2,
      z + 0.41,
      1.0,
      1.6,
      20,
      32,
      (c, w, h) => {
        c.fillStyle = '#0c1020';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#dff6ff';
        c.fillRect(1, 1, w - 2, 21);
        const pal = [MAG, CY, YEL, VIO, '#ff7a2a', '#2f6bff'];
        for (let j = 0; j < 3; j++)
          for (let i = 0; i < 5; i++) {
            c.fillStyle = pal[(i * 2 + j * 3) % 6];
            c.fillRect((2 + i * 3.6) | 0, 3 + j * 7, 2, 4);
            c.fillStyle = '#51607e';
            c.fillRect(1, 8 + j * 7, w - 2, 1);
          }
        c.fillStyle = col;
        c.fillRect(1, 23, w - 2, 3);
        c.fillStyle = CY;
        c.fillRect(15, 27, 3, 2);
        c.fillStyle = '#05060c';
        c.fillRect(3, 28, 9, 3);
      },
      { group: G.SIGN2, power: 1.15 },
    );
  },
  stool(b, x, z, h = 0.6, col = '#b3122f') {
    b.cyl(x, h - 0.1, z, 0.27, 0.12, 8, { tint: col });
    b.box(x, 0, z, 0.09, h - 0.1, 0.09, { tint: '#8d93ad' });
    b.box(x, 0, z, 0.44, 0.05, 0.44, { tint: '#4b4a66' });
  },
  crate(b, x, z, s, col = '#c77b3a', y = 0, a = 0) {
    b.box(x, y, z, s, s * 0.8, s, { tint: col, tex: 'plank', rot: [0, a, 0] });
  },
  bag(b, x, z, s = 0.6) {
    b.box(x, 0, z, s, s * 0.7, s * 0.9, { tint: '#2c2a44', rot: [0, 0.5, 0] });
    b.box(x, s * 0.65, z, s * 0.4, s * 0.25, s * 0.35, { tint: '#2c2a44', rot: [0, 0.2, 0] });
  },
  tank(b, x, y, z, r) {
    // the eight glowing rings are the token gauge
    b.cyl(x, y, z, r * 0.8, 2.76, 10, { tint: '#1b2546', tex: 'panel' });
    for (let i = 0; i < 8; i++)
      b.cyl(x, y + 0.12 + i * 0.32, z, r, 0.22, 10, {
        tint: '#27406a',
        glow: CY,
        emit: 1.25,
        group: G.TANK + i,
        lit: true,
        cell: 9,
      });
    for (const [h, k, t] of [
      [-0.12, 1.12, 0.16],
      [2.66, 1.12, 0.16],
      [2.82, 0.6, 0.18],
    ])
      b.cyl(x, y + h, z, r * k, t, 10, { tint: '#8d93ad', tex: 'panel' });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.78;
      b.box(x + Math.cos(a) * r * 1.04, y, z + Math.sin(a) * r * 1.04, 0.1, 2.71, 0.1, { tint: '#9aa0bc' });
    }
  },
  rack(b, x, z, r, { X = false, y = 0, h = 2.7 } = {}) {
    // X turns the lights towards +x
    b.box(x, y, z, X ? 0.8 : 1, h, X ? 1 : 0.8, { tint: '#2f2f4d', tex: 'panel' });
    for (let i = 0; i < Math.floor(h / 0.26) - 1; i++) {
      const at = y + 0.2 + i * 0.26;
      b.box(x + (X ? 0.41 : 0), at, z + (X ? 0 : 0.41), X ? 0.03 : 0.84, 0.18, X ? 0.84 : 0.03, {
        tint: '#15121f',
        tex: 'grate',
      });
      for (let k = 0; k < 4; k++)
        if (r() < 0.75) {
          const o = -0.32 + k * 0.14;
          b.box(x + (X ? 0.435 : o), at + 0.06, z + (X ? -o : 0.435), X ? 0.02 : 0.07, 0.06, X ? 0.07 : 0.02, {
            tint: r() < 0.7 ? CY : MAG,
            emit: 1.8,
            group: r() < 0.5 ? G.BLINK : G.ON,
          });
        }
    }
  },
  bike(b, x, z, a, col) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const at = (u, y, w, h, d, o) => b.box(x + u * c, y, z - u * s, w, h, d, { ...o, rot: [0, a, 0] });
    for (const u of [-0.72, 0.72]) {
      at(u, 0, 0.62, 0.62, 0.17, { tint: '#15121f' });
      at(u, 0.2, 0.24, 0.24, 0.2, { tint: CY, emit: 1.1 });
    }
    at(0, 0.36, 1.15, 0.34, 0.32, { tint: col, tex: 'panel' });
    at(0.2, 0.68, 0.55, 0.2, 0.34, { tint: col });
    at(-0.38, 0.7, 0.62, 0.1, 0.3, { tint: '#15121f' });
    at(-0.8, 0.66, 0.3, 0.16, 0.26, { tint: col });
    at(0.62, 0.7, 0.09, 0.42, 0.6, { tint: '#3a3354' });
    at(0.92, 0.56, 0.06, 0.16, 0.24, { tint: '#dff6ff', emit: 1.8 });
    at(-0.97, 0.7, 0.04, 0.08, 0.24, { tint: MAG, emit: 2 });
  },
  bottles(b, x0, x1, y, z, r) {
    for (let x = x0; x < x1; x += 0.2 + r() * 0.16)
      b.box(x, y, z, 0.11, 0.2 + r() * 0.26, 0.11, {
        tint: [MAG, CY, AMB, VIO, '#ffb45e', '#e8e4ff'][(r() * 6) | 0],
        emit: 0.55,
        lit: true,
        group: G.WARM,
      });
  },
  /** Tea tins, with a cup here and there. */
  tins(b, x0, x1, y, z, r) {
    for (let x = x0; x < x1; x += 0.3 + r() * 0.12) {
      if (r() < 0.28) {
        b.box(x, y, z, 0.17, 0.13, 0.17, { tint: '#f3efe6' });
        b.box(x + 0.11, y + 0.04, z, 0.05, 0.06, 0.05, { tint: '#f3efe6' });
        continue;
      }
      const h = 0.2 + r() * 0.14;
      const tint = ['#1f8f6a', '#c0445a', '#d8935a', '#3a6fb0', '#e0c25a', '#7a4fc0'][(r() * 6) | 0];
      b.box(x, y, z, 0.2, h, 0.2, { tint, tex: 'panel' });
      b.box(x, y + h, z, 0.15, 0.04, 0.15, { tint: '#d8deee' });
      b.box(x, y + h * 0.3, z + 0.105, 0.13, h * 0.36, 0.01, { tint: '#ffe2ae', emit: 0.5, lit: true, group: G.WARM });
    }
  },
  /** Stacks of bowls and plates, with a bottle of soy or sake in between. */
  bowls(b, x0, x1, y, z, r) {
    for (let x = x0; x < x1; x += 0.36 + r() * 0.1) {
      if (r() < 0.34) {
        b.box(x, y, z, 0.12, 0.26, 0.12, { tint: r() < 0.5 ? '#2a1a1c' : '#e8e4ff' });
        b.box(x, y + 0.26, z, 0.06, 0.1, 0.06, { tint: MAG, emit: 0.5, lit: true, group: G.WARM });
        continue;
      }
      const tint = ['#d9304a', '#2f5fc0', '#f3efe6', '#1f8f8a'][(r() * 4) | 0];
      const n = 2 + ((r() * 3) | 0);
      for (let i = 0; i < n; i++) {
        b.box(x, y + i * 0.09, z, 0.18, 0.05, 0.18, { tint });
        b.box(x, y + 0.05 + i * 0.09, z, 0.27, 0.04, 0.27, {
          tint: i % 2 ? '#ffd9a0' : tint,
          emit: 0.12,
          lit: true,
          group: G.WARM,
        });
      }
    }
  },
  /** A cocktail glass with something glowing in it. */
  cocktail(b, x, y, z, tint, k = 1) {
    const steel = { tint: '#c9d4ea' };
    b.box(x, y, z, 0.16 * k, 0.02 * k, 0.16 * k, steel);
    b.box(x, y + 0.02 * k, z, 0.035 * k, 0.14 * k, 0.035 * k, steel);
    [
      [0.09, 0],
      [0.17, 0.055],
      [0.25, 0.11],
    ].forEach(([w, up]) =>
      b.box(x, y + (0.16 + up) * k, z, w * k, 0.055 * k, w * k, { tint, emit: 0.75, lit: true, group: G.WARM }),
    );
    b.box(x + 0.1 * k, y + 0.3 * k, z, 0.07 * k, 0.09 * k, 0.03 * k, { tint: YEL, emit: 0.5, lit: true });
  },
  /** A teacup of any size. o: tint and light of the cup; the handle points along +x before it is turned by ry. */
  cup(b, x, y, z, r, o, ry = 0, tea = '#c8742a') {
    b.cyl(x, y, z, r * 0.5, r * 0.12, 8, o);
    [
      [0.62, 0.12, 0.2],
      [0.8, 0.32, 0.26],
      [0.93, 0.58, 0.3],
      [1, 0.88, 0.3],
    ].forEach(([k, up, h]) => b.cyl(x, y + r * up, z, r * k, r * h, 8, o));
    b.cyl(x, y + r * 1.18, z, r * 0.88, r * 0.02, 8, { tint: tea, emit: 0.6, lit: true, group: G.WARM });
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const part = (u, up, w, h) =>
      b.box(x + u * c * r, y + up * r, z - u * s * r, w * r, h * r, 0.16 * r, { ...o, rot: [0, ry, 0], bottom: true });
    part(1.16, 0.94, 0.42, 0.14);
    part(1.35, 0.5, 0.14, 0.58);
    part(1.12, 0.42, 0.46, 0.14);
  },
  /** A short curtain in a doorway, with one character on it and slits to walk through. */
  noren(s, x, y, z, w, h, tint, colour, ch, o) {
    const at = Math.round(w * 22);
    const high = Math.round(h * 22);
    s.add(
      x,
      y,
      z,
      w,
      h,
      at,
      high,
      (c, W, H) => {
        c.fillStyle = tint;
        c.fillRect(0, 0, W, H);
        c.fillStyle = '#1a1020';
        c.fillRect(0, 0, W, 2);
        ink.text(c, ch, W / 2, H * 0.52, Math.round(H * 0.72), colour, 800);
        for (const k of [0.25, 0.5, 0.75]) c.clearRect(Math.round(W * k), Math.round(H * 0.78), 1, H);
      },
      o,
    );
  },
  /** A round paper lantern that hangs from y. */
  lantern(b, x, y, z, tint, k = 1) {
    b.box(x, y - 0.12 * k, z, 0.03, 0.12 * k, 0.03, { tint: '#1a1626' });
    for (const o of [-0.6, -0.17]) b.cyl(x, y + o * k, z, 0.1 * k, 0.05 * k, 6, { tint: '#1a1626' });
    b.cyl(x, y - 0.55 * k, z, 0.17 * k, 0.38 * k, 8, { tint, emit: 1.1, lit: true, cell: 9, group: G.LANTERN });
  },
  /** A screen in a frame, facing +z before it is turned by ry. */
  terminal({ b, screen }, desk, x, y, z, ry, w = 0.95, h = 0.62, tilt = -0.08) {
    b.box(x - Math.sin(ry) * 0.1, y, z - Math.cos(ry) * 0.1, w + 0.12, h + 0.12, 0.14, {
      tint: '#3a3558',
      tex: 'panel',
      rot: [tilt, ry, 0],
      ghost: true,
    });
    screen(desk, x, y + h / 2 + 0.06, z, w, h, ry, tilt);
  },
  bulbs(b, a, c, sag, n) {
    b.cable(a, c, sag, { n: 9, t: 0.035 });
    for (let i = 1; i < n; i++) {
      const f = i / n;
      b.box(
        a[0] + (c[0] - a[0]) * f,
        a[1] + (c[1] - a[1]) * f - Math.sin(f * Math.PI) * sag - 0.17,
        a[2] + (c[2] - a[2]) * f,
        0.12,
        0.15,
        0.12,
        { tint: i % 3 ? '#ffd27a' : MAG, emit: 1.7, group: G.LANTERN },
      );
    }
  },
};
