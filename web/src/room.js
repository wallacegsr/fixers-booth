// Inside Chrome & Tonic: five desks and a bar with Hermes behind it.
import { Builder, DESKS, G, ICON, ink } from './kit.js';
import { Panel, hologram, materials, shaft, steam } from './engine.js';
import { AMB, BLU, CY, MAG, P, PALETTE, TOP, YEL, floorCable, slab } from './props.js';
import { names } from './place.js';

// Chair position, and whether the desk is on the chair's left (facing the window) or behind it (facing the bar).
const SEATS = [[4.3, 1.7, false], [-3.9, 0.2, true], [-3.9, 3.6, true], [0.3, 5.3, false], [4.3, 5.0, false]];
const STOOLS = [-3.0, -1.4, 0.2, 1.8];

export const room = { seed: 44, skyPower: 0.4, design({ b, f, s, r, root, world, screen }) {
  // ---- shell
  slab(b, 15.6, 13.6);
  f.box(0, -0.1, 0, 15, 0.1, 13, { tint: '#5d5790', tex: 'paver', skip: TOP }); f.box(-0.4, -0.085, 1.3, 4.6, 0.1, 4.6, { tint: '#6a3b8f', tex: 'tile', skip: TOP });
  const W = { tint: '#5b5384', tex: 'concrete' }; b.box(0, 0, -6.65, 15.6, 5.4, 0.3, W); b.box(-7.65, 0, 0, 0.3, 5.4, 13.6, W);
  b.box(0, 0, -6.45, 15, 1.1, 0.1, { tint: '#1f6f7a', tex: 'tile' }); b.box(-7.45, 0, 0, 0.1, 1.1, 13, { tint: '#1f6f7a', tex: 'tile' });
  b.box(0, 5.4, -6.65, 15.8, 0.12, 0.5, { tint: '#3a3558', tex: 'panel' }); b.box(-7.65, 5.4, 0, 0.5, 0.12, 13.8, { tint: '#3a3558', tex: 'panel' });
  b.box(0, 5.0, -6.42, 15, 0.07, 0.06, { tint: MAG, emit: 1.5, group: G.SIGN }); b.box(-7.42, 5.0, 0, 0.06, 0.07, 13, { tint: CY, emit: 1.4, group: G.SIGN2 });

  // ---- bar
  b.box(-1, 0, -3.3, 8.4, 1.02, 0.7, { tint: '#8a4b2c', tex: 'plank' }); b.box(-1, 1.02, -3.25, 8.7, 0.1, 1.0, { tint: '#d8935a', tex: 'plank' });
  b.box(-1, 0.86, -2.93, 8.4, 0.05, 0.03, { tint: MAG, emit: 1.8, group: G.SIGN }); b.box(-1, 0, -2.93, 8.4, 0.09, 0.04, { tint: CY, emit: 0.9, group: G.SIGN2 });
  b.box(3, 0, -4.7, 0.7, 1.02, 2.2, { tint: '#8a4b2c', tex: 'plank' }); b.box(3, 1.02, -4.7, 0.9, 0.1, 2.3, { tint: '#d8935a', tex: 'plank' });
  b.box(-1.6, 1.4, -6.42, 6.6, 2.3, 0.06, { tint: '#b56a3a', tex: 'plank' });
  for (const y of [1.6, 2.3, 3.0]) { b.box(-1.6, y, -6.22, 6.6, 0.08, 0.45, { tint: '#6b3f28', tex: 'plank' }); P.bottles(b, -4.7, 1.6, y + 0.08, -6.22, r); b.box(-1.6, y - 0.05, -6.0, 6.6, 0.04, 0.03, { tint: AMB, emit: 1.6, group: G.WARM }); }
  b.box(-4, 1.12, -3.45, 1.15, 0.72, 0.6, { tint: '#aeb9d0', tex: 'panel' }); b.box(-4, 1.84, -3.45, 0.95, 0.14, 0.5, { tint: '#b3122f', tex: 'panel' }); b.box(-4, 1.3, -3.13, 0.8, 0.07, 0.03, { tint: CY, emit: 1.6 });
  for (const [x, z] of [[2.3, -3.2], [2.6, -3.35], [2.9, -3.15]]) b.box(x, 1.12, z, 0.2, 0.2, 0.2, { tint: '#f3efe6' });
  STOOLS.forEach((x, i) => P.stool(b, x, -2.3, 0.68, i === 2 ? '#22a89c' : '#b3122f'));
  for (const x of [-3.2, -1.0, 1.2]) { b.box(x, 3.5, -3.2, 0.04, 1.9, 0.04, { tint: '#1a1626' }); b.cyl(x, 3.2, -3.2, 0.34, 0.3, 8, { tint: '#d8785a' }); b.box(x, 3.13, -3.2, 0.34, 0.07, 0.34, { tint: '#ffe2ae', emit: 2.2, group: G.WARM }); }

  // ---- walls: skyline, neon, call sign, order board
  b.box(3.55, 2.15, -6.4, 2.7, 2.35, 0.1, { tint: '#1a1430' }); const board = new Panel(80, 68, { power: 1.25 }); const bp = board.plane(2.55, 2.17); bp.position.set(3.55, 3.32, -6.33); root.add(bp);
  b.box(-7.5, 1.35, 1.1, 0.14, 3, 5.2, { tint: '#2b2547' }); s.add(-7.41, 2.85, 1.1, 4.9, 2.7, 98, 54, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#160a3a'); g.addColorStop(0.7, '#6a1a7a'); g.addColorStop(1, '#ff3f7a'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    for (let l = 0; l < 3; l++) for (let x = -4; x < w;) { const bw = 7 + r() * 12 | 0; const bh = 12 + r() * (38 - l * 9) | 0; c.fillStyle = ['#3a1f6e', '#241448', '#120a28'][l]; c.fillRect(x, h - bh, bw, bh); for (let i = 0; i < bw * bh / 16; i++) if (r() < 0.42) { c.fillStyle = [CY, MAG, '#ffd27a', '#8f7bff'][(r() * 4) | 0]; c.fillRect(x + 1 + (r() * (bw - 2) | 0), h - bh + 2 + (r() * (bh - 3) | 0), 1, 1); } x += bw + 1; }
    c.fillStyle = 'rgba(190,220,255,.75)'; for (let i = 0; i < 46; i++) c.fillRect(r() * w | 0, r() * h | 0, 1, 2 + r() * 3 | 0);
  }, { ry: Math.PI / 2, group: G.ON, power: 0.85 });
  for (const z of [-0.6, 1.1, 2.8]) b.box(-7.36, 1.4, z, 0.08, 2.9, 0.08, { tint: '#2b2547' }); b.box(-7.36, 2.8, 1.1, 0.08, 0.08, 5, { tint: '#2b2547' }); b.box(-7.25, 1.25, 1.1, 0.5, 0.12, 5.4, { tint: '#8d87ad', tex: 'concrete' });
  s.add(-7.4, 3.3, -4.2, 1.9, 1.9, 30, 30, (c, w, h) => { ink.text(c, '夜', w / 2, h / 2 + 1, 27, '#ff4a7d', 800); }, { ry: Math.PI / 2, group: G.SIGN, power: 2.4 });
  b.box(0.2, 4.15, -6.38, 1.5, 0.85, 0.1, { tint: '#1a1430' }); s.add(0.2, 4.57, -6.31, 1.4, 0.76, 28, 15, (c, w, h) => { c.fillStyle = YEL; c.fillRect(0, 0, w, h); ink.text(c, '呼出', 10, 8, 11, '#17110a', 800); ink.bits(c, ICON.bang, 19, 4, 1, '#17110a'); }, { group: G.ALERT, power: 1.9 });

  // ---- desks
  const desks = SEATS.map(([x, z, side], i) => {
    const at = (u, v) => (side ? [x - u, z + v] : [x + v, z - u]); const dim = (u, v) => (side ? [u, v] : [v, u]); const ry = side ? Math.PI / 2 : 0; const own = { group: G.DESK + i };
    const [dx, dz] = at(1.15, 0); const [w1, d1] = dim(0.95, 2.5); b.box(dx, 0, dz, w1, 0.9, d1, { tint: '#3a3558', tex: 'tech' }); b.box(dx, 0.9, dz, w1 + 0.1, 0.07, d1 + 0.1, { tint: '#8d87ad', tex: 'panel' });
    const [ex, ez] = at(0.66, 0); const [w2, d2] = dim(0.03, 2.5); b.box(ex, 0.8, ez, w2, 0.05, d2, { tint: '#0d0a18', glow: '#ffffff', emit: 1.5, ...own });
    for (const [v, a, w] of [[-0.82, 0.35, 0.72], [0, 0, 0.95], [0.82, -0.35, 0.72]]) {
      const [px, pz] = at(1.28 - Math.abs(v) * 0.16, v); const q = ry + a; const c = Math.cos(q); const n = Math.sin(q);
      b.box(px - n * 0.1, 0.97, pz - c * 0.1, w + 0.12, 0.74, 0.14, { tint: '#3a3558', tex: 'panel', rot: [-0.08, q, 0], ghost: true }); screen(i, px, 1.34, pz, w, 0.62, q, -0.08);
    }
    const [kx, kz] = at(0.88, 0); const [w3, d3] = dim(0.24, 0.8); b.box(kx, 0.97, kz, w3, 0.05, d3, { tint: '#d8deee', tex: 'grate' });
    b.box(x, 0.45, z, 0.72, 0.14, 0.72, { tint: '#b3122f', tex: 'panel' }); b.cyl(x, 0, z, 0.12, 0.45, 6, { tint: '#8d93ad' }); b.box(x, 0, z, 0.7, 0.07, 0.7, { tint: '#4b4a66' });
    b.light(dx, 1.9, dz, i % 2 ? CY : MAG, 1.7, 4);
    return { x, z, ry: side ? -Math.PI / 2 : Math.PI, drone: [x, 2.6, z] };
  });
  // Lit floor cables from the servers to each desk, in the desk's status colour.
  [[[4.9, -5.5], [4.9, 0.05]], [[4.5, -5.5], [4.5, -1.4], [-5.05, -1.4], [-5.05, -1.1]], [[4.3, -5.5], [4.3, -1.65], [-5.95, -1.65], [-5.95, 3.6], [-5.55, 3.6]],
    [[4.7, -5.5], [4.7, -1.0], [2.3, -1.0], [2.3, 4.15], [1.6, 4.15]], [[5.1, -5.5], [5.1, -2.3], [6.1, -2.3], [6.1, 3.85], [5.6, 3.85]]].forEach((path, i) => floorCable(b, i, path));
  b.box(-7.38, 3.5, 4.6, 0.2, 0.8, 1.2, { tint: '#3a3558', tex: 'tech' }); b.box(6.2, 4.35, -6.4, 1.2, 0.6, 0.2, { tint: '#3a3558', tex: 'tech' });
  [['#b3122f', 0, 0.9], ['#1f8f8a', 0.35, 1.3], ['#5a2fd0', -0.35, 1.7]].forEach(([tint, o, sag]) => { b.cable([-7.35, 3.9, 4.6 + o], [-5.4, 1.4, 3.6 + o], sag * 0.7, { n: 12, t: 0.065, tint }); b.cable([6.2 + o, 4.3, -6.35], [4.3 + o, 1.4, 0.2], sag, { n: 12, t: 0.065, tint }); });

  // ---- table, servers, token tank, clutter
  b.cyl(0.2, 0, 1.4, 0.75, 0.7, 10, { tint: '#3a3558', tex: 'tech' }); b.cyl(0.2, 0.7, 1.4, 1.05, 0.12, 10, { tint: '#8d93ad', tex: 'panel' }); b.cyl(0.2, 0.82, 1.4, 0.9, 0.02, 10, { tint: '#14808a', emit: 0.5, group: G.SCREEN });
  for (const x of [5.2, 6.35]) P.rack(b, x, -5.95, r); P.tank(b, 6.4, 0.15, -3.4, 0.62); b.cable([6.4, 2.9, -3.4], [5.2, 2.8, -5.6], 0.4, { t: 0.08, tint: '#b3122f' });
  b.box(-6.85, 0, 5.4, 0.9, 1.0, 1.1, { tint: '#5a2fd0', tex: 'panel' }); b.box(-7.0, 1.0, 5.4, 0.6, 1.2, 1.1, { tint: '#5a2fd0', tex: 'panel' }); screen(DESKS, -6.69, 1.55, 5.4, 0.85, 0.65, Math.PI / 2, 0); b.box(-6.7, 1.0, 5.4, 0.6, 0.06, 1.0, { tint: MAG, emit: 0.9 }); b.box(-6.72, 2.05, 5.4, 0.1, 0.14, 1.0, { tint: AMB, emit: 0.8 });
  P.crate(b, -6.6, -5.5, 0.9, '#5a6fb0'); P.crate(b, -6.55, -5.5, 0.7, '#c77b3a', 0.72, 0.3); P.crate(b, 6.8, 5.8, 0.8, '#5a6fb0', 0, 0.2);
  for (let i = 0; i < 26; i++) b.box(-6.9 + r() * 0.8, 0.55 + r() * 1.3, -2.9 + r() * 0.8 - 0.4, 0.26, 0.26, 0.26, { tint: r() < 0.5 ? '#1f9c8a' : '#2fc7a0' }); b.box(-6.6, 0, -3.0, 0.6, 0.55, 0.6, { tint: '#b3122f', tex: 'panel' });

  b.light(-3.2, 2.9, -3.0, AMB, 3.4, 6).light(-1.0, 2.9, -3.0, AMB, 3.4, 6).light(1.2, 2.9, -3.0, AMB, 3.4, 6).light(-1.6, 2.6, -5.2, AMB, 2.6, 5);
  b.light(-6.2, 3.3, -4.0, MAG, 5, 7).light(-6.0, 2.9, 1.1, '#c44dff', 6, 8).light(0.2, 1.9, 1.4, CY, 2.4, 5).light(5.8, 2.2, -4.4, CY, 3.2, 6).light(3.4, 3.0, -5.2, CY, 1.8, 4);
  b.light(9, 9, 1, BLU, 30, 22, { soft: 0.8 }).light(0, 9, 10, '#c04aff', 32, 22, { soft: 0.8 });
  b.light(0.4, 4.2, -4.6, '#fff', 6, 9, { stat: true }).light(-3.4, 3.6, 2.4, '#fff', 4, 7, { stat: true }).light(3.8, 3.6, 3.0, '#fff', 4, 7, { stat: true });

  return {
    view: { w: 21.6, h: 17, target: [0.1, 2.15, 0.1], focus: [0.1, 1.6, 0.6], yaw: 45, pitch: 31, yawRange: 38 }, env: { wet: 0, gloss: 0.2, rain: 0, clip: 99 },
    desks, rest: STOOLS.map((x) => ({ x, z: -2.3, ry: Math.PI, seat: 0.09, drone: [x, 2.7, -2.3] })), hermes: [-1.0, -4.35, 0],
    board: { panel: board, draw(c, w, h, rows) { c.fillStyle = '#081414'; c.fillRect(0, 0, w, h); ink.frame(c, w, h, CY); ink.text(c, '注文', w / 2, 10, 13, '#ffb45e', 800); c.fillStyle = '#1f5a5c'; c.fillRect(4, 18, w - 8, 1); names(c, rows, 5, 22, 9, 5); } },
    /** The table shows one tower per project, taller with more jobs. */
    projects(list) {
      if (!list.length) return null; const v = [];
      list.forEach(([, n], i) => { const a = i * Math.PI / 3; const h = Math.min(11, 2 + n); for (let y = 0; y < h; y++) for (const [k, l] of [[0, 0], [1, 0], [0, 1], [1, 1]]) v.push([Math.cos(a) * 0.5 + k * 0.13 - 0.06, y * 0.14, Math.sin(a) * 0.5 + l * 0.13 - 0.06, 0.11, PALETTE[i]]); });
      const city = hologram(v, { power: 0.5, group: G.SCREEN }); city.position.set(0.2, 0.98, 1.4); return city;
    },
    finish() {
      root.add(steam([[-4.0, 1.95, -3.45, '#ffcf9a', 1.5], [2.6, 1.35, -3.2, '#ffcf9a', 0.8]]), ...[-3.2, -1.0, 1.2].map((x) => shaft(x, 3.15, -3.2, 0.95, 2.1, '#ffb45e', 0.13, G.WARM)));

      // Ticket rail: tickets move while jobs are running.
      const rails = [[[-0.4, 3.85, -3.6], [-0.4, 3.85, 0.2], [-2.9, 3.85, 0.2], [-2.9, 3.85, 3.0]], [[-0.4, 3.85, -1.2], [3.2, 3.85, -1.2], [3.2, 3.85, 0.6]]]; const rb = new Builder({ cell: 9 });
      for (const p of rails) for (let i = 1; i < p.length; i++) rb.beam(p[i - 1], p[i], 0.07, { tint: '#8d93ad' }); root.add(rb.mesh(materials().base, world));
      const paper = new Panel(12, 15, { power: 1 }); paper.draw((c, w, h) => { c.fillStyle = '#f3efe6'; c.fillRect(0, 0, w, h); c.fillStyle = MAG; c.fillRect(1, 1, w - 2, 2); c.fillStyle = '#3a3354'; for (let i = 0; i < 4; i++) c.fillRect(2, 5 + i * 2, 4 + ((i * 5) % 5), 1); c.fillStyle = CY; c.fillRect(8, 12, 3, 2); });
      const along = (p, d) => { for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][2] - p[i - 1][2]); if (d <= l) return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * d / l, p[i - 1][2] + (p[i][2] - p[i - 1][2]) * d / l]; d -= l; } return [p.at(-1)[0], p.at(-1)[2]]; };
      const tickets = [[0, 0], [1, 1.5], [0, 4.6]].map(([k, o]) => { const t = paper.plane(0.5, 0.62); t.rotation.y = Math.PI / 4; root.add(t); return { t, p: rails[k], o, L: k ? 5.4 : 9.1 }; }); let run = 0;
      return { tick(t, dt, { working }) { run += dt * (working ? 0.9 : 0); tickets.forEach((x, i) => { x.t.visible = i < working; const [px, pz] = along(x.p, (run + x.o) % x.L); x.t.position.set(px, 3.48, pz); x.t.rotation.z = Math.sin(t * 2 + x.o) * 0.08; }); } };
    },
  };
} };
