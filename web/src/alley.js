// The alley: a noodle stall under the elevated line, capsule rooms, and a shrine full of servers.
import * as THREE from 'three';
import { Builder, G, ICON, ink, rng } from './kit.js';
import { Panel, U, hologram, materials, rain, steam } from './engine.js';
import { STATUS_COLOR, STATUS_ICON } from './cast.js';
import { AMB, BLU, CY, MAG, P, PALETTE, TOP, VIO, YEL, floorCable, slab } from './props.js';
import { names } from './place.js';

const STOOLS = [0.35, null, -1.35, 2.05, -3.05]; // counter seats from the middle outwards; the second desk is the shrine
const SHRINE = [6.05, 1.8]; const BENCH = [2.45, 3.75, 5.05];

export const alley = { seed: 77, skyPower: 0.44, design(kit) {
  const { b, f, s, r, root, world } = kit;
  slab(b, 14, 12);
  f.box(0, -0.1, 0, 14, 0.1, 12, { tint: '#5a5580', tex: 'asphalt', skip: TOP }); f.box(-0.45, -0.085, 0.75, 7.4, 0.1, 2.7, { tint: '#7d78a6', tex: 'paver', skip: TOP }); f.box(0, -0.085, 5.6, 14, 0.1, 0.45, { tint: '#4b4a66', tex: 'grate', skip: TOP });

  // ---- towers, stepped so the back corner stays low and the picture stays close
  [[-5.5, 3, 8.6, '#4f4a78', 'concrete'], [-2.1, 3.8, 9.7, '#5b4a78', 'brick'], [1.7, 3.8, 10.9, '#46507e', 'corr'], [5.3, 3.4, 12.3, '#55487f', 'concrete']].forEach(([x, w, h, tint, tex], i) => {
    b.box(x, 0, -5.4, w, h, 1.2, { tint, tex, cell: 0.7 }); b.box(x, h, -5.4, w + 0.1, 0.18, 1.3, { tint: '#3a3558', tex: 'panel' });
    for (let y = 6.75; y < h - 1.25; y += 1.75) for (const o of [-0.85, 0.85]) P.window(b, x + o, y, -4.8, 1.05, 1.0, 'z', G.TOWN, PALETTE[(i * 2 + (o > 0 ? 1 : 0) + Math.floor(y)) % 6], r, r() < 0.62 ? 0.8 : 0.04);
  });
  b.box(-2.1, 9.88, -5.4, 0.1, 1.2, 0.1, { tint: '#aeb9d0' }); b.box(-2.1, 11.08, -5.4, 0.15, 0.15, 0.15, { tint: MAG, emit: 2.5, group: G.BLINK }); P.ac(b, 0.9, 11.08, -5.3, false); P.ac(b, 2.6, 11.08, -5.4, false);

  // ---- elevated line
  b.box(0, 5.5, -3.2, 14, 0.42, 3, { tint: '#5b5384', tex: 'concrete' }); for (const z of [-1.72, -4.68]) b.box(0, 5.92, z, 14, 0.36, 0.14, { tint: '#8d87ad', tex: 'panel' });
  b.box(0, 5.6, -1.66, 14, 0.07, 0.04, { tint: MAG, emit: 1.3, group: G.SIGN2 }); for (const z of [-2.6, -3.8]) b.box(0, 5.92, z, 14, 0.07, 0.1, { tint: '#aeb9d0' });
  for (const x of [-5.2, 4.1]) { b.box(x, 0, -3.3, 1.0, 5.5, 1.4, { tint: '#6a6394', tex: 'concrete' }); b.box(x, 4.9, -3.2, 1.6, 0.6, 2.6, { tint: '#6a6394', tex: 'concrete' }); b.box(x, 0.3, -2.58, 1.02, 0.7, 0.04, { tint: '#ffcf3a', tex: 'hazard' }); }

  // ---- stall
  b.box(-0.45, 0, -2.6, 7.1, 3.6, 0.16, { tint: '#b56a3a', tex: 'plank' }); b.box(-4.0, 0, -1.85, 0.16, 3.6, 1.5, { tint: '#8a4b2c', tex: 'plank' });
  for (const y of [1.35, 1.95, 2.55]) { b.box(-0.45, y, -2.36, 6.5, 0.07, 0.32, { tint: '#6b3f28', tex: 'plank' }); P.bottles(b, -3.6, 2.7, y + 0.07, -2.36, r); b.box(-0.45, y - 0.04, -2.2, 6.5, 0.035, 0.03, { tint: AMB, emit: 1.6, group: G.WARM }); }
  b.box(-0.45, 0, -0.75, 6.9, 1.0, 0.5, { tint: '#8a4b2c', tex: 'plank' }); b.box(-0.45, 1.0, -0.68, 7.1, 0.09, 0.85, { tint: '#d8935a', tex: 'plank' });
  for (const x of [-3.95, 3.05]) b.box(x, 0, -1.05, 0.16, 3.75, 0.16, { tint: '#6b3f28', tex: 'plank' });
  b.box(-0.45, 3.85, -1.8, 7.6, 0.14, 2.0, { tint: '#c0445a', tex: 'corr', rot: [0.12, 0, 0] }); b.box(-0.45, 3.46, -0.72, 7.3, 0.86, 0.12, { tint: '#1a1430' });
  s.add(-0.45, 3.89, -0.65, 7.2, 0.8, 162, 18, (c, w, h) => { c.fillStyle = '#12061c'; c.fillRect(0, 0, w, h); ink.frame(c, w, h, MAG); [...'電脳屋台'].forEach((ch, i) => ink.text(c, ch, 42 + i * 26, 10, 15, '#ff7aa0', 700)); ink.bits(c, ICON.cup, 9, 4, 1, CY); ink.bits(c, ICON.cup, w - 19, 4, 1, CY); }, { group: G.SIGN, power: 1.6 });
  // the pot, bowls and a lucky cat
  b.cyl(1.2, 1.09, -0.85, 0.26, 0.42, 8, { tint: '#aeb9d0', tex: 'panel' }); b.box(1.2, 1.51, -0.85, 0.44, 0.05, 0.44, { tint: '#3a3354' });
  for (const [x, z] of [[-0.45, -0.45], [2.75, -0.5], [-2.2, -0.42]]) { b.box(x, 1.09, z, 0.26, 0.13, 0.26, { tint: '#d9304a' }); b.box(x, 1.22, z, 0.2, 0.02, 0.2, { tint: '#ffd9a0', emit: 0.25, lit: true }); }
  b.box(-2.2, 1.09, -0.95, 0.28, 0.3, 0.22, { tint: '#f3efe6' }); b.box(-2.2, 1.39, -0.94, 0.26, 0.2, 0.2, { tint: '#f3efe6' }); for (const o of [-0.09, 0.09]) b.box(-2.2 + o, 1.59, -0.95, 0.07, 0.07, 0.07, { tint: MAG }); b.box(-2.06, 1.42, -0.86, 0.07, 0.28, 0.07, { tint: '#f3efe6' }); b.box(-2.2, 1.33, -0.82, 0.2, 0.04, 0.02, { tint: YEL, emit: 0.8 });

  // ---- counter seats: the lantern, the counter edge and the floor cable show each seat's status
  const desks = STOOLS.map((x, i) => {
    if (x === null) return { x: SHRINE[0], z: SHRINE[1], ry: -Math.PI / 2, drone: [SHRINE[0] - 0.2, 2.9, SHRINE[1] + 0.2] };
    const own = { group: G.DESK + i }; P.stool(b, x, 0.62, 0.6, i === 2 ? '#22a89c' : '#b3122f'); P.terminal(kit, i, x, 1.09, -0.62, 0.22, 0.88, 0.54);
    b.box(x, 0.84, -0.485, 1.5, 0.06, 0.03, { tint: '#0d0a18', glow: '#ffffff', emit: 1.5, ...own });
    b.cyl(x, 2.62, -0.78, 0.25, 0.5, 8, { tint: '#2a2434', glow: '#ffffff', emit: 1.05, lit: true, cell: 9, ...own }); for (const y of [2.56, 3.12]) b.box(x, y, -0.78, 0.3, 0.06, 0.3, { tint: '#1a1626' }); b.box(x, 3.18, -0.78, 0.03, 0.3, 0.03, { tint: '#1a1626' });
    return { x, z: 0.62, ry: Math.PI - 0.12, drone: [x, 2.7, 1.9] };
  });
  [[0.35, 0], [-1.35, 2], [2.05, 3], [-3.05, 4]].forEach(([x, i]) => { const z = 1.45 + (2.05 - x) * 0.13; floorCable(b, i, [[3.3, z], [x, z], [x, 0.9]]); });

  // ---- capsule rooms: one lit window for every job that is resting
  const room = [0, 1, 2, 3, 4]; let k2 = 0;
  for (let k = 0; k < 3; k++) {
    const y = k * 2.35; const o = k === 1 ? 0.2 : 0; const face = -4.4 + o;
    b.box(-5.68 + o, y, 1.6, 2.56, 2.3, 5.0, { tint: ['#4a6a94', '#8a4a6a', '#5a5a94'][k], tex: 'panel' }); b.box(-5.68 + o, y + 2.22, 1.6, 2.62, 0.12, 5.14, { tint: '#2b2547' });
    P.window(b, face, y + 0.75, 0.1, 1.2, 0.95, 'x', G.WIN + room[k2++], PALETTE[k], r); if (k) P.window(b, -5.7 + o, y + 0.75, 4.1, 1.5, 0.95, 'z', G.WIN + room[k2++], PALETTE[k + 2], r);
    b.box(face + 0.02, y + 0.05, 2.7, 0.08, 1.8, 0.95, { tint: '#23307a', tex: 'panel' }); b.box(face + 0.1, y + 1.95, 2.7, 0.06, 0.08, 0.95, { tint: k === 1 ? MAG : CY, emit: 1.7, group: G.SIGN2 });
    if (k) { b.box(-3.9, y - 0.08, 2.1, 0.95, 0.1, 3.6, { tint: '#3a3558', tex: 'grate' }); for (let i = 0; i <= 9; i++) b.box(-3.46, y, 0.36 + i * 0.387, 0.05, 0.6, 0.05, { tint: '#211d36' }); b.box(-3.46, y + 0.6, 2.1, 0.07, 0.06, 3.6, { tint: '#aeb9d0' }); }
  }
  for (let i = 0; i < 15; i++) b.box(-3.7, 0.2 + i * 0.32, 4.15, 0.05, 0.05, 0.46, { tint: '#c9a0b8' }); for (const z of [3.92, 4.38]) b.box(-3.7, 0, z, 0.06, 5.0, 0.06, { tint: '#c9a0b8' });
  P.tank(b, -6.05, 7.5, 0.15, 0.75); for (const [i, j] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) b.box(-6.05 + i, 7.04, 0.15 + j, 0.12, 0.4, 0.12, { tint: '#8d93ad' }); P.ac(b, -4.85, 7.16, -0.2, true); P.ac(b, -6.2, 7.16, 3.4, false);
  b.box(-5.1, 7.65, 2.5, 3.2, 1.95, 0.2, { tint: '#211d36', tex: 'panel', rot: [0, Math.PI / 4, 0] }); for (const o of [-0.8, 0.8]) b.box(-5.1 + o * 0.7, 7.1, 2.5 - o * 0.7, 0.14, 0.6, 0.14, { tint: '#8d93ad' });
  const board = new Panel(92, 52, { power: 1.25 }); const bp = board.plane(3.0, 1.7); bp.rotation.y = Math.PI / 4; bp.position.set(-5.02, 8.63, 2.58); root.add(bp);

  // ---- finished jobs wait on the bench by the machines
  P.vending(b, s, -6.2, 4.75, '#1f6f8f'); P.vending(b, s, -4.95, 4.75, '#c0203f');
  b.box(-2.85, 0.47, 3.75, 0.6, 0.12, 4.0, { tint: '#d8935a', tex: 'plank' }); for (const z of [2.0, 3.75, 5.5]) b.box(-2.85, 0, z, 0.46, 0.47, 0.12, { tint: '#8d93ad', tex: 'panel' }); b.box(-2.54, 0.44, 3.75, 0.03, 0.05, 4.0, { tint: '#5ef08a', emit: 1.1 });

  // ---- shrine of servers, the fifth desk
  const red = { tint: '#e0263f', emit: 0.22, lit: true, solid: true }; const own = { group: G.DESK + 1 };
  for (const z of [0.3, 3.3]) { b.box(5.1, 0, z, 0.26, 3.2, 0.26, red); b.box(5.1, 0, z, 0.42, 0.3, 0.42, { tint: '#1a1626' }); }
  b.box(5.1, 3.2, 1.8, 0.36, 0.24, 4.4, red); b.box(5.1, 3.44, 1.8, 0.5, 0.12, 4.7, { tint: '#1a1626' }); b.box(5.1, 2.6, 1.8, 0.2, 0.2, 3.4, red); b.box(5.3, 3.28, 1.8, 0.03, 0.07, 4.3, { tint: '#0d0a18', glow: '#ffffff', emit: 1.6, ...own });
  for (let i = 0; i < 4; i++) b.box(5.12, 2.32, 0.95 + i * 0.57, 0.03, 0.28, 0.16, { tint: '#f3efe6' });
  b.box(4.15, 0, 1.8, 1.7, 0.22, 2.9, { tint: '#8d87ad', tex: 'concrete' }); const q = rng(5); for (const z of [0.95, 2.65]) P.rack(b, 4.0, z, q, { X: true, y: 0.22, h: 2.0 }); b.box(4.2, 0.22, 1.8, 0.7, 0.72, 0.66, { tint: '#3a3558', tex: 'tech' }); P.terminal(kit, 1, 4.45, 0.94, 1.8, Math.PI / 2, 0.62, 0.56);
  b.box(5.03, 0.02, 1.8, 0.04, 0.05, 2.6, { tint: '#0d0a18', glow: '#ffffff', emit: 1.2, ...own, ghost: true }); floorCable(b, 1, [[5.0, 1.55], [5.7, 1.55]]); floorCable(b, 1, [[5.0, 2.05], [5.7, 2.05]]);
  P.crate(b, ...SHRINE, 0.72, '#5a2fd0'); b.cable([4.0, 2.2, 0.95], [4.1, 4.9, -2.5], 0.5, { t: 0.08, tint: '#b3122f' }); b.cable([4.0, 2.2, 2.6], [4.3, 4.9, -2.5], 0.8, { t: 0.07, tint: '#1f6f7a' });

  // ---- signs
  const blade = (x, y, z, w, h, txt, col, group, sz) => { b.box(x, y, z, 0.2, h, w, { tint: '#1a1430', tex: 'panel' }); s.add(x + 0.115, y + h / 2, z, w - 0.08, h - 0.08, Math.round(w * 20), Math.round(h * 20), (c, W, H) => { c.fillStyle = '#0b0614'; c.fillRect(0, 0, W, H); ink.frame(c, W, H, col); ink.vertical(c, txt, W / 2, H / 2 - (txt.length - 1) * sz * 0.52, sz, sz * 1.04, col); }, { ry: Math.PI / 2, group, power: 2 }); };
  blade(3.6, 7.9, -4.15, 1.3, 4.6, '夜間通信', MAG, G.SIGN, 21); blade(-0.2, 8.2, -4.3, 1.0, 2.5, '薬局', '#5ef0c8', G.SIGN2, 17);
  b.box(5.4, 10.7, -4.72, 2.8, 1.05, 0.2, { tint: '#1a1430', tex: 'panel' }); s.add(5.4, 11.22, -4.61, 2.6, 0.9, 52, 18, (c, w, h) => { c.fillStyle = '#0b0614'; c.fillRect(0, 0, w, h); ink.frame(c, w, h, CY); ink.text(c, 'ネット', w / 2, h / 2 + 1, 14, CY); }, { group: G.SIGN2, power: 1.9 });
  // bell that rings when somebody needs you, hung from the line
  b.box(3.9, 4.55, -1.5, 0.06, 1.0, 0.06, { tint: '#8d93ad' }); b.box(3.9, 3.4, -1.45, 1.25, 1.15, 0.16, { tint: '#1a1430' });
  s.add(3.9, 3.98, -1.35, 1.15, 1.05, 18, 17, (c, w, h) => { c.fillStyle = YEL; c.fillRect(0, 0, w, h); ink.bits(c, ['....##....', '...####...', '..######..', '..######..', '..######..', '..######..', '.########.', '##########', '..........', '....##....'], 4, 3, 1, '#17110a'); }, { group: G.ALERT, power: 1.3 });

  // ---- clutter
  P.bulbs(b, [-4.35, 7.1, 3.9], [6.8, 6.1, -1.65], 0.25, 13); b.cable([-4.35, 6.8, 0.4], [4.1, 5.5, -1.7], 0.6, { n: 10 });
  P.bike(b, 1.7, 4.4, 0.25, '#e0203a'); P.crate(b, 6.3, -1.2, 1.0, '#5a6fb0'); P.crate(b, 6.25, -1.2, 0.8, '#c77b3a', 0.8, 0.3); P.crate(b, 6.4, -0.1, 0.65, '#c77b3a', 0, 0.2); P.bag(b, 6.5, 3.5, 0.5); P.bag(b, 5.6, -2.3, 0.7);
  b.box(6.75, 0, -4.4, 0.3, 5.5, 0.3, { tint: '#b06a44' });

  b.light(-2.6, 3.0, -1.5, AMB, 2.3, 6.5).light(0.0, 3.0, -1.5, AMB, 2.4, 6.5).light(2.4, 3.0, -1.5, AMB, 2.0, 6).light(-0.6, 2.7, 1.5, '#ff8a5a', 3.4, 6.5).light(2.2, 2.3, 1.4, '#ff5a4a', 2.2, 5);
  b.light(4.9, 9, -3.2, MAG, 7, 9).light(0.9, 8.4, -3.4, '#5ef0c8', 3.4, 6).light(5.9, 2.3, 1.8, MAG, 3.6, 6).light(5.0, 1.6, 1.8, CY, 2.4, 4).light(-5.5, 1.5, 5.7, CY, 3.0, 5).light(-3.0, 4.2, 2.2, VIO, 4, 6).light(-1.4, 3.2, 4.0, '#ffc070', 3.2, 6).light(2.4, 2.6, 5.6, '#b9c4ff', 3.0, 5).light(-5.0, 9.6, 1.6, CY, 3.2, 5);
  b.light(12, 11, 0, BLU, 50, 24, { soft: 0.8 }).light(-3, 12, 13, '#c04aff', 50, 24, { soft: 0.8 });
  b.light(2.6, 3.8, 0.6, '#fff', 7, 10, { stat: true }).light(-3.9, 9, 3.9, '#fff', 5, 7, { stat: true }).light(-0.8, 2.6, -1.4, '#fff', 1.6, 5, { stat: true });

  return {
    view: { w: 19.4, h: 18.4, target: [0, 3.75, 0], focus: [0.4, 1.5, 0.8], yaw: 45, pitch: 29, yawRange: 40 }, env: { wet: 0.55, gloss: 0, rain: 1, clip: 7.02 },
    desks, rest: BENCH.map((z) => ({ x: -2.8, z, ry: Math.PI / 2, drone: [-1.9, 2.7, z] })), hermes: [-1.1, -1.42, 0.35],
    /** The roof screen: what matters most right now, and who it is about. */
    board: { panel: board, draw(c, w, h, rows, mood) {
      const shown = STATUS_COLOR[mood] ? mood : 'idle'; const col = STATUS_COLOR[shown]; const n = rows.filter((j) => j.status === shown).length;
      c.fillStyle = '#070b16'; c.fillRect(0, 0, w, h); ink.frame(c, w, h, col); c.fillStyle = col; c.fillRect(34, 5, 1, h - 10); ink.bits(c, STATUS_ICON[shown], 6, n ? 6 : 14, 3, col); if (n) { c.font = '800 15px ui-monospace, Menlo, Consolas, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(n), 17, 42); }
      if (rows.length) names(c, rows, 39, 6, 9, 5); else ink.text(c, '休憩中', 63, 26, 14, '#7d8cff', 800); // on a break
    } },
    /** A hologram tree with one bough of blossom per project, fuller with more jobs. */
    projects(list) {
      const v = []; const hr = rng(15); for (let i = 0; i < 26; i++) { const k = i / 26; v.push([Math.sin(k * 3) * 0.3, k * 1.7, 0, 0.13, '#b98aff']); }
      const spots = [[0.1, 2.15, 0.1], [-0.75, 1.6, 0.25], [0.85, 1.65, -0.2], [0.15, 1.6, 0.8], [-0.1, 1.7, -0.8], [0.05, 2.75, 0]];
      list.forEach(([, n], i) => { const [x, y, z] = spots[i]; const size = 0.42 + Math.min(9, n) * 0.035; for (let j = 0; j < 30 + Math.min(9, n) * 8; j++) { const a = hr() * 6.28; const u = hr() * 2 - 1; const k = size * Math.cbrt(hr()); v.push([x + Math.cos(a) * Math.sqrt(1 - u * u) * k, y + u * k * 0.6, z + Math.sin(a) * Math.sqrt(1 - u * u) * k, 0.09 + hr() * 0.08, PALETTE[(i + 2) % 6]]); } });
      const tree = hologram(v, { power: 0.2, group: G.SCREEN }); tree.position.set(5.5, 0.1, 4.85); tree.scale.setScalar(1.1); return tree;
    },
    finish() {
      root.add(rain(300, [14, 15, 12], 4), steam([[2.8, 0, 5.6, '#8f7bff', 2.6], [-0.9, 0, 5.6, '#6fa8ff', 1.9], [1.2, 1.6, -0.85, '#ffcf9a', 1.4]]));
      // The train runs while there is work under way, and finishes its last trip when there isn't.
      const tb = new Builder({ cell: 1 }); for (let c = 0; c < 3; c++) { const x = (c - 1) * 5.3; tb.box(x, 0.25, 0, 5.1, 1.75, 1.9, { tint: '#aeb9d0', tex: 'panel', ghost: true }); tb.box(x, 2.0, 0, 4.9, 0.14, 1.6, { tint: '#5a5478', ghost: true }); tb.box(x, 0.55, 0.96, 5.1, 0.12, 0.02, { tint: MAG, emit: 1.4 }); for (let i = 0; i < 5; i++) tb.box(x - 1.9 + i * 0.95, 0.95, 0.96, 0.66, 0.62, 0.03, { tint: '#ffcf8a', emit: 0.75 }); }
      const train = new THREE.Group(); train.position.set(0, 5.95, -3.2); train.updateMatrixWorld(true); train.add(tb.mesh(materials().base, { ...world, matrix: train.matrixWorld })); root.add(train);
      let tx = 99; let before = 0; let resting = 0; const lit = Array(5).fill(0); const order = [3, 1, 4, 2, 0];
      return {
        jobs(list) { resting = list.filter((j) => j.status === 'idle').length; },
        tick(t, dt, { busy }) {
          const step = Math.max(0, Math.min(0.2, t - before)); before = t; if (tx < 40) tx += step * 7; else if (busy) tx = -16; train.position.x = tx; train.visible = Math.abs(tx) < 15.5;
          const k = 1 - Math.exp(-dt * 3); order.forEach((w, i) => { lit[w] += ((i < resting ? 1 : 0.06) - lit[w]) * k; U.uG.value[G.WIN + w] = lit[w]; });
        },
      };
    },
  };
} };
