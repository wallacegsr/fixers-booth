// The street: The Steep End, a tea and coffee café that is open to the corner, with the Fixer's Booth sign above it. Every job has a window upstairs, and the doors lead to the other places.
import * as THREE from 'three';
import { Builder, G, ICON, ink, rng } from './kit.js';
import { Panel, hologram, materials, rain, shaft, steam } from './engine.js';
import { STATUS_COLOR, STATUS_ICON } from './cast.js';
import { AMB, BLU, CY, MAG, P, PALETTE, TOP, VIO, YEL, floorCable, slab } from './props.js';
import { URGENT } from './seats.js';
import { VIEW } from './views.js';

const SEATS = [
  ['bar', -1.8],
  ['booth', -1.15],
  ['bar', -3.6],
  ['booth', -2.5],
  ['bar', -5.4],
]; // counter stools and net booths, taking turns
const BENCH = [0.5, 1.7, 2.9];
const POND = [5.95, -5.35];
const CUP = [0.68, -0.35];
const POST = [1.5, 11.15, -1.17]; // the big teacup on the roof, and what its tea bag hangs from
const DARK = { tint: '#0d0a18', glow: '#ffffff' };
const PLAIN = () => 1;

/** A carp seen from the side, swimming towards +x. */
function koi(colour) {
  const v = [];
  const r = rng(9);
  const st = 0.21;
  for (let x = -1.7; x <= 1.5; x += st) {
    const R = Math.sin(Math.pow((x + 1.7) / 3.2, 0.62) * Math.PI) * 0.48 + 0.06;
    for (let y = -0.63; y <= 0.63; y += st)
      for (let z = -0.42; z <= 0.42; z += st) {
        const d = (y * y) / (R * R) + (z * z) / (R * R * 0.55);
        if (d <= 1 && d >= 0.22)
          v.push([
            x,
            y,
            z,
            0.17,
            Math.sin(x * 3.1 + 1) + Math.sin(y * 4 + x * 2) > 1 ? '#ffffff' : r() < 0.12 ? '#d8f4ff' : colour,
          ]);
      }
  }
  for (let i = 0; i < 7; i++)
    for (let j = -i * 0.5; j <= i * 0.5; j++) v.push([-1.78 - i * 0.16, j * 0.2, 0, 0.15, i > 4 ? '#ffffff' : colour]);
  for (let i = 0; i < 4; i++)
    for (const s of [-1, 1])
      for (let j = 0; j < 2; j++)
        v.push([0.5 - i * 0.14 - j * 0.12, -0.14 - i * 0.06, s * (0.42 + i * 0.14), 0.14, '#ffffff']);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) v.push([0.3 - i * 0.18, 0.52 + j * 0.16, 0, 0.14, colour]);
  return v;
}

export const street = {
  seed: 21,
  skyPower: 0.44,
  design(kit) {
    const { b, f, s, r, root, world } = kit;
    // ---- ground
    slab(b, 15, 14);
    f.box(-1.3, -0.1, -1.3, 12.4, 0.1, 11.4, { tint: '#7d78a6', tex: 'paver', skip: TOP });
    f.box(0, -0.1, 5.7, 15, 0.1, 2.6, { tint: '#4a4668', tex: 'asphalt', skip: TOP });
    f.box(6.2, -0.1, -1.3, 2.6, 0.1, 11.4, { tint: '#4a4668', tex: 'asphalt', skip: TOP });
    for (let i = 0; i < 6; i++)
      f.box(-6.3 + i * 0.8, -0.085, 5.7, 0.45, 0.1, 2.2, { tint: '#c9c4e6', tex: 'concrete', skip: TOP });
    for (let i = 0; i < 3; i++)
      f.box(0.4 + i * 2.2, -0.085, 5.7, 1.1, 0.1, 0.14, { tint: '#d8b23a', tex: 'concrete', skip: TOP });
    for (let i = 0; i < 3; i++)
      f.box(6.2, -0.085, -1.6 + i * 2.2, 0.14, 0.1, 1.1, { tint: '#d8b23a', tex: 'concrete', skip: TOP });
    b.box(-1.3, 0, 4.4, 12.4, 0.13, 0.2, { tint: '#8d87ad', tex: 'concrete' });
    b.box(4.9, 0, 0.35, 0.2, 0.13, 8.1, { tint: '#8d87ad', tex: 'concrete' });
    b.box(2.2, 0.005, 4.4, 2.4, 0.135, 0.21, { tint: '#ffcf3a', tex: 'hazard' });

    // ---- ground floor, open to the street
    const brick = { tint: '#6a5a8c', tex: 'brick' };
    const wall = { tint: '#5b5384', tex: 'concrete' };
    b.box(-2.8, 0, -3.6, 8.8, 3.95, 6.2, brick);
    b.box(-7.05, 0, 0.55, 0.3, 3.95, 2.1, brick);
    b.box(1.38, 0, 1.38, 0.4, 3.95, 0.4, { tint: '#3a3558', tex: 'panel' });
    b.box(-2.7, 0, 0.55, 8.5, 0.07, 2.1, { tint: '#a8683c', tex: 'plank' });
    b.box(-2.8, 0, -0.45, 8.6, 3.95, 0.1, { tint: '#b56a3a', tex: 'plank' });
    for (const y of [1.45, 2.05, 2.65]) {
      b.box(-3.65, y, -0.24, 6.2, 0.07, 0.32, { tint: '#6b3f28', tex: 'plank' });
      P.tins(b, -6.5, -0.7, y + 0.07, -0.24, r);
      b.box(-3.65, y - 0.04, -0.08, 6.2, 0.035, 0.03, { tint: AMB, emit: 1.6, group: G.WARM });
    }
    b.box(-3.6, 0, 1.48, 5.9, 1.0, 0.5, { tint: '#8a4b2c', tex: 'plank' });
    b.box(-3.6, 1.0, 1.55, 6.1, 0.09, 0.85, { tint: '#d8935a', tex: 'plank' });
    // a brass urn that is always on
    const brass = { tint: '#e6b04a', tex: 'panel' };
    b.cyl(-6.25, 1.09, 1.45, 0.2, 0.1, 8, brass);
    b.cyl(-6.25, 1.19, 1.45, 0.29, 0.42, 8, brass);
    b.cyl(-6.25, 1.61, 1.45, 0.2, 0.1, 8, brass);
    b.box(-6.25, 1.71, 1.45, 0.1, 0.12, 0.1, { tint: '#1a1626' });
    b.box(-6.25, 1.27, 1.78, 0.07, 0.07, 0.16, brass);
    b.box(-6.25, 1.42, 1.735, 0.3, 0.05, 0.02, { tint: AMB, emit: 1.4, group: G.WARM });
    for (const x of [-4.5, -4.25, -2.75]) b.box(x, 1.09, 1.72, 0.16, 0.18, 0.16, { tint: '#f3efe6' });
    // the way in
    b.box(0.4, 0, -0.38, 1.5, 2.65, 0.08, { tint: '#1a1430', tex: 'panel' });
    s.add(
      0.4,
      1.33,
      -0.33,
      1.3,
      2.5,
      26,
      50,
      (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#1c0c34');
        g.addColorStop(0.6, '#4a1454');
        g.addColorStop(1, '#8a1f5a');
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, '#ff4a7d', 1);
        ink.words(c, 'BAR', w / 2, 5, 1, '#ff8ab0');
        ink.bits(c, ICON.cocktail, 8, 17, 1, CY);
        c.fillStyle = '#ff4a7d';
        c.fillRect(11, 19, 4, 1);
        c.fillStyle = YEL;
        c.fillRect(17, 15, 2, 2);
        c.fillStyle = '#1a0a26';
        c.fillRect(3, 34, w - 6, 3);
        for (const x of [6, 12, 18]) {
          c.fillRect(x, 38, 3, 1);
          c.fillRect(x + 1, 39, 1, 7);
        }
        c.fillStyle = AMB;
        c.fillRect(3, 33, w - 6, 1);
        c.fillStyle = '#f3efe6';
        c.fillRect(w - 5, 26, 1, 6);
      },
      { group: G.SIGN, power: 1.5 },
    );

    b.box(0.4, 2.71, -0.33, 1.5, 0.09, 0.08, { ...DARK, emit: 1.7, group: G.PLACE + 1 });

    // ---- upper floors
    b.box(-2.675, 3.95, -2.425, 9.05, 0.3, 8.55, { tint: '#3a3558', tex: 'panel' });
    b.box(-2.675, 4.17, 1.87, 9.05, 0.07, 0.04, { tint: CY, emit: 1.6, group: G.SIGN2 });
    b.box(1.87, 4.0, -2.425, 0.04, 0.07, 8.55, { tint: CY, emit: 1.6, group: G.SIGN2 });
    b.box(-2.8, 4.25, -2.55, 8.8, 4.3, 8.3, wall);
    b.box(-2.8, 6.32, -2.55, 8.98, 0.16, 8.48, { tint: '#8d87ad', tex: 'concrete' });
    for (const x of [-7.1, -2.5]) b.box(x, 4.25, 1.66, 0.16, 4.3, 0.13, { tint: '#c06a3a' });
    for (const z of [-1.8, -1.98]) b.box(1.68, 4.25, z, 0.14, 4.5, 0.14, { tint: '#b06a44' });
    const windows = [];
    const W = 1.45;
    const H = 1.3;
    for (const [x, z, fl] of [
      [-1.3, 0, 0],
      [0, -0.55, 0],
      [-3.48, 0, 0],
      [0, -2.97, 0],
      [-1.3, 0, 1],
      [0, -0.55, 1],
      [-6.12, 0, 0],
      [0, -5.75, 0],
      [-3.48, 0, 1],
      [0, -2.97, 1],
      [-6.12, 0, 1],
      [0, -5.75, 1],
    ]) {
      // two columns for each place, near the way in, filled from the corner outwards
      const y = fl ? 6.93 : 4.8;
      const side = !x;
      P.window(b, side ? 1.6 : x, y, side ? z : 1.6, W, H, side ? 'x' : 'z', G.ON, '#ffffff', PLAIN, 0);
      windows.push([
        side ? 1.662 : x,
        y + H / 2,
        side ? z : 1.662,
        W,
        H,
        side ? Math.PI / 2 : 0,
        0,
        x < -3 ? 'street' : z < -2 ? 'alley' : 'room',
      ]);
    }
    const plates = [
      ['street', -4.8, 1.75, 0],
      ['room', 0.02, 1.75, 0],
      ['alley', 1.75, -4.36, Math.PI / 2],
    ].map(([id, x, z, ry]) => {
      const X = !!ry;
      b.box(X ? 1.67 : x, 4.82, X ? z : 1.67, X ? 0.14 : 0.9, 1.22, X ? 0.9 : 0.14, { tint: '#1a1430' });
      return [x, 5.43, z, 0.86, 1.17, ry, 0, id];
    });
    [
      [-4.8, 1.65, 4.3, 0.05, 0],
      [-0.36, 1.65, 3.98, 0.05, 1],
      [1.65, 0, 0.05, 3.35, 1],
      [1.65, -4.35, 0.05, 4.5, 2],
    ].forEach(([x, z, w, d, i]) => b.box(x, 8.42, z, w, 0.07, d, { ...DARK, emit: 1.5, group: G.PLACE + i })); // a line over each group, in the most urgent status of its place
    b.box(-4.85, 6.72, 2.05, 4.0, 0.1, 0.9, { tint: '#3a3558', tex: 'grate' });
    for (let i = 0; i <= 12; i++) b.box(-6.8 + i * 0.325, 6.82, 2.46, 0.05, 0.5, 0.05, { tint: '#211d36' });
    b.box(-4.85, 7.32, 2.46, 4.0, 0.06, 0.08, { tint: MAG, emit: 0.8, group: G.SIGN2 });
    for (let i = 0; i < 16; i++)
      b.box(-6.7 + r() * 0.9, 6.78 - r() * 0.32, 2.44 + r() * 0.2, 0.22, 0.22, 0.22, {
        tint: r() < 0.5 ? '#1f9c8a' : '#176d74',
      });
    P.ac(b, 0.35, 6.55, 1.84, false);
    P.ac(b, 1.84, 7.0, -4.36, true);

    // ---- roof
    b.box(-2.8, 8.55, -2.55, 9.0, 0.2, 8.5, { tint: '#6a5a8c', tex: 'concrete' });
    b.box(-2.8, 8.75, 1.6, 9.0, 0.32, 0.16, wall);
    b.box(1.6, 8.75, -2.55, 0.16, 0.32, 8.5, wall);
    b.box(-5.1, 8.75, -4.7, 3.7, 1.7, 3.6, brick);
    b.box(-5.1, 10.45, -4.7, 3.9, 0.16, 3.8, { tint: '#3a3558', tex: 'panel' });
    b.box(-6.3, 10.6, -5.6, 0.1, 1.1, 0.1, { tint: '#aeb9d0' });
    for (const y of [11.0, 11.35]) b.box(-6.3, y, -5.6, 1.0 - (y - 11) * 0.9, 0.05, 0.05, { tint: '#aeb9d0' });
    b.box(-6.3, 11.7, -5.6, 0.14, 0.14, 0.14, { tint: MAG, emit: 2.5, group: G.BLINK });
    P.tank(b, -0.5, 9.2, -4.5, 1.05);
    for (const [i, j] of [
      [-0.65, -0.65],
      [0.65, -0.65],
      [-0.65, 0.65],
      [0.65, 0.65],
    ])
      b.box(-0.5 + i, 8.75, -4.5 + j, 0.13, 0.5, 0.13, { tint: '#8d93ad' });
    P.ac(b, 0.6, 8.75, -3.0, true);
    P.ac(b, 0.6, 8.75, -2.0, true);
    b.cyl(-3.9, 10.6, -4.1, 0.5, 0.1, 8, { tint: '#aeb9d0' });
    const BX = -2.75;
    const BZ = -0.25;
    b.box(BX, 9.4, BZ, 3.75, 2.2, 0.2, { tint: '#211d36', tex: 'panel', rot: [0, Math.PI / 4, 0] });
    for (const o of [-1.1, 1.1]) b.box(BX + o * 0.707, 8.75, BZ - o * 0.707, 0.15, 0.75, 0.15, { tint: '#8d93ad' });
    const board = new Panel(92, 52, { power: 1.25 });
    const bp = board.plane(3.5, 1.98);
    bp.rotation.y = Math.PI / 4;
    bp.position.set(BX + 0.08, 10.5, BZ + 0.08);
    root.add(bp);
    // roof garden and a warm string of bulbs
    for (const [x, z, w, d] of [
      [-6.6, 0.95, 1.0, 0.7],
      [-6.6, -1.3, 0.7, 1.6],
    ]) {
      b.box(x, 8.75, z, w, 0.36, d, { tint: '#b3122f', tex: 'panel' });
      for (let i = 0; i < 9; i++)
        b.box(x + (r() - 0.5) * w * 0.8, 9.05 + r() * 0.35, z + (r() - 0.5) * d * 0.8, 0.26, 0.26, 0.26, {
          tint: r() < 0.5 ? '#1f9c8a' : '#2fc7a0',
        });
    }
    for (const [x, z] of [
      [-7.0, -2.6],
      [-7.0, 1.4],
    ])
      b.box(x, 8.75, z, 0.08, 1.7, 0.08, { tint: '#8d93ad' });
    P.bulbs(b, [-7.0, 10.45, -2.6], [-7.0, 10.45, 1.4], 0.45, 7);
    // the big cup of tea, and the post its tea bag hangs from
    const china = { tint: '#f6f1e6', emit: 0.13, lit: true, solid: true, group: G.SIGN2 };
    b.cyl(CUP[0], 8.75, CUP[1], 1.18, 0.09, 8, china);
    P.cup(b, CUP[0], 8.84, CUP[1], 0.88, china, Math.PI * 1.25);
    b.cyl(CUP[0], 9.69, CUP[1], 0.888, 0.07, 8, { tint: '#22d0b8', emit: 0.7, group: G.SIGN2 });
    s.add(
      CUP[0] + 0.66,
      9.46,
      CUP[1] + 0.66,
      0.68,
      0.68,
      22,
      22,
      (c, w, h) => {
        ink.text(c, '茶', w / 2, h / 2 + 1, 21, '#0b5a44', 700);
      },
      { ry: Math.PI / 4, group: G.ON, power: 1 },
    );
    b.cyl(POST[0], 8.75, POST[2], 0.13, 0.12, 6, { tint: '#3a3558' });
    b.box(POST[0], 8.75, POST[2], 0.1, POST[1] - 8.75, 0.1, { tint: '#8d93ad' });
    // a cat on the parapet
    const fur = { tint: '#2a2440' };
    b.box(-0.6, 9.07, 1.6, 0.4, 0.26, 0.2, fur);
    b.box(-0.33, 9.24, 1.62, 0.22, 0.2, 0.2, fur);
    for (const o of [-0.07, 0.07]) {
      b.box(-0.33 + o, 9.44, 1.62, 0.06, 0.08, 0.06, fur);
      b.box(-0.33 + o, 9.32, 1.73, 0.04, 0.05, 0.02, { tint: CY, emit: 1.6 });
    }
    b.box(-0.84, 8.85, 1.72, 0.07, 0.42, 0.07, fur);

    // ---- signs
    b.box(2.35, 4.4, 2.35, 1.56, 5.35, 0.26, { tint: '#1a1430', tex: 'panel', rot: [0, Math.PI / 4, 0] });
    for (const y of [4.8, 8.4]) b.beam([1.6, y, 1.6], [2.4, y, 2.4], 0.12, { tint: '#8d93ad' });
    const q = 0.135 * 0.7071;
    s.add(
      2.35 + q,
      7.075,
      2.35 + q,
      1.5,
      5.3,
      33,
      117,
      (c, w, h) => {
        c.fillStyle = '#12061c';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, MAG);
        [...'FIXER'].forEach((ch, i) => ink.letter(c, ch, 5, 5 + i * 17, 2, '#ff4a7d'));
        c.fillRect(9, 90, 2, 5);
        ink.letter(c, 'S', 5, 98, 2, '#ff4a7d');
        [...'BOOTH'].forEach((ch, i) => ink.letter(c, ch, 18, 9 + i * 21, 2, CY));
      },
      { ry: Math.PI / 4, group: G.SIGN, power: 2.1 },
    );
    b.box(-3.6, 3.9, 1.95, 5.8, 0.68, 0.14, { tint: '#1a1430' });
    s.add(
      -3.6,
      4.24,
      2.03,
      5.7,
      0.64,
      163,
      18,
      (c, w, h) => {
        c.fillStyle = '#081018';
        c.fillRect(0, 0, w, h);
        ink.words(c, 'THE STEEP END', w / 2, 2, 2, ['#ffb45e', '#5ef0c8', '#ffb45e']);
      },
      { group: G.SIGN2, power: 1.7 },
    );
    b.box(-6.55, 2.62, 4.0, 0.95, 0.86, 0.12, { tint: '#1a1430' });
    s.add(
      -6.55,
      3.05,
      4.07,
      0.9,
      0.8,
      18,
      16,
      (c, w, h) => {
        c.fillStyle = YEL;
        c.fillRect(0, 0, w, h);
        ink.bits(c, ICON.bang, 5, 4, 1, '#17110a');
      },
      { group: G.ALERT, power: 1.4 },
    );
    b.box(-0.2, 0, 3.25, 0.62, 0.85, 0.09, { tint: '#6b3f28', tex: 'plank', rot: [0, 0.5, 0] });
    s.add(
      -0.17,
      0.46,
      3.31,
      0.52,
      0.7,
      14,
      19,
      (c, w, h) => {
        c.fillStyle = '#17110a';
        c.fillRect(0, 0, w, h);
        ink.vertical(c, '喫茶', w / 2, 5, 9, 9, '#ffb45e');
      },
      { ry: 0.5, group: G.WARM, power: 1 },
    );

    // ---- seats: each one's lights show its status
    const desks = SEATS.map(([kind, at], i) => {
      const own = { ...DARK, group: G.DESK + i };
      if (kind === 'bar') {
        P.stool(b, at, 2.85, 0.6, i === 2 ? '#22a89c' : '#b3122f');
        P.terminal(kit, i, at, 1.09, 1.61, 0.22, 0.88, 0.54);
        b.box(at, 0.84, 1.745, 1.6, 0.06, 0.03, { ...own, emit: 1.5 });
        const cup = { tint: '#2a2434', glow: '#ffffff', emit: 1.05, lit: true, cell: 9, group: G.DESK + i };
        for (const [y, k, h] of [
          [3.04, 0.32, 0.2],
          [3.24, 0.28, 0.14],
          [3.38, 0.2, 0.1],
        ])
          b.cyl(at, y, 1.95, k, h, 8, cup);
        b.cyl(at, 3.48, 1.95, 0.12, 0.05, 8, { tint: '#1a1626' });
        b.box(at, 3.53, 1.95, 0.03, 0.41, 0.03, { tint: '#1a1626' });
        for (const [x, y, w, h] of [
          [0.36, 3.33, 0.14, 0.05],
          [0.42, 3.15, 0.05, 0.22],
          [0.36, 3.12, 0.14, 0.05],
        ])
          b.box(at + x, y, 1.95, w, h, 0.06, { ...cup, bottom: true }); // a teacup, upside down
        const z = 3.35 + i * 0.09;
        floorCable(b, i, [
          [3.0, z],
          [at, z],
          [at, 3.15],
        ]);
        return { x: at, z: 2.85, ry: Math.PI - 0.12, drone: [at + 0.2, 2.75, 3.9] };
      }
      b.box(1.72, 0, at, 0.24, 2.5, 1.2, { tint: '#3a3558', tex: 'tech' });
      b.box(2.0, 2.5, at, 0.85, 0.12, 1.24, { tint: '#2b2547', tex: 'panel' });
      b.box(1.85, 0, at - 0.6, 0.5, 2.5, 0.06, { tint: '#5a2fd0', tex: 'panel' });
      b.box(2.05, 0.92, at, 0.5, 0.07, 1.1, { tint: '#8d87ad', tex: 'panel' });
      b.box(2.12, 0.99, at, 0.2, 0.04, 0.6, { tint: '#d8deee', tex: 'grate' });
      P.terminal(kit, i, 1.98, 1.12, at, Math.PI / 2, 0.92, 0.6, -0.05);
      b.box(2.44, 2.52, at, 0.03, 0.08, 1.24, { ...own, emit: 1.6 });
      b.box(2.32, 0.93, at, 0.03, 0.05, 1.1, { ...own, emit: 1.4 });
      P.stool(b, 2.9, at, 0.6, '#5a2fd0');
      const x = 3.55 + i * 0.06;
      floorCable(b, i, [
        [3.2, at],
        [x, at],
        [x, 3.2],
      ]);
      return { x: 2.9, z: at, ry: -Math.PI / 2, drone: [3.2, 2.9, at + 0.3] };
    });
    s.add(
      1.85,
      3.0,
      -1.83,
      2.3,
      0.62,
      60,
      16,
      (c, w, h) => {
        c.fillStyle = '#071018';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, CY);
        ink.text(c, '紅茶 珈琲', w / 2, 8.5, 12, CY);
      },
      { ry: Math.PI / 2, group: G.SIGN2, power: 1.7 },
    );
    b.box(1.72, 2.66, -1.83, 0.2, 0.7, 2.4, { tint: '#1a1430' });
    b.box(3.4, 0, 3.62, 0.9, 0.72, 0.5, { tint: '#3a3558', tex: 'tech' });
    b.box(3.4, 0.72, 3.62, 0.96, 0.06, 0.56, { tint: '#8d93ad', tex: 'panel' });
    for (let i = 0; i < 4; i++)
      b.box(3.13 + i * 0.18, 0.5, 3.88, 0.08, 0.08, 0.02, {
        tint: i % 2 ? MAG : CY,
        emit: 1.8,
        group: i % 3 ? G.ON : G.BLINK,
      });

    // ---- finished jobs wait for the bus home
    b.box(4.25, 0.47, 1.7, 0.6, 0.12, 3.7, { tint: '#d8935a', tex: 'plank' });
    for (const z of [0.05, 1.7, 3.35]) b.box(4.25, 0, z, 0.46, 0.47, 0.12, { tint: '#8d93ad', tex: 'panel' });
    b.box(4.56, 0.44, 1.7, 0.03, 0.05, 3.7, { tint: '#5ef08a', emit: 1.1 });
    b.box(4.45, 0, 4.05, 0.09, 2.7, 0.09, { tint: '#8d93ad' });
    b.box(4.45, 1.95, 4.05, 0.72, 0.86, 0.1, { tint: '#1a1430', rot: [0, Math.PI / 4, 0] });
    s.add(
      4.49,
      2.38,
      4.09,
      0.66,
      0.8,
      15,
      18,
      (c, w, h) => {
        c.fillStyle = '#0a1a1c';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, '#5ef08a');
        ink.vertical(c, 'バス', w / 2, 5, 8, 8, '#9ff5bd');
      },
      { ry: Math.PI / 4, group: G.ON, power: 1.1 },
    );

    // ---- the gate to the alley, and the arcade beside it
    b.box(2.95, 0, -5.5, 2.7, 3.9, 3.0, { tint: '#4f4a78', tex: 'brick' });
    b.box(2.95, 3.9, -5.5, 2.8, 0.14, 3.1, { tint: '#3a3558', tex: 'panel' });
    s.add(2.95, 1.5, -3.97, 2.2, 3.0, 44, 60, VIEW.alley, { group: G.TOWN, power: 1.15 });
    const red = { tint: '#e0263f', emit: 0.2, lit: true, solid: true };
    for (const x of [1.98, 3.95]) {
      b.box(x, 0, -3.72, 0.24, 3.1, 0.24, red);
      b.box(x, 0, -3.72, 0.38, 0.26, 0.38, { tint: '#1a1626' });
    }
    b.box(2.96, 3.1, -3.72, 2.66, 0.22, 0.34, red);
    b.box(2.96, 3.32, -3.72, 2.8, 0.1, 0.44, { tint: '#1a1626' });
    b.box(2.96, 2.68, -3.72, 1.9, 0.14, 0.18, red);
    b.box(2.96, 2.92, -3.64, 1.72, 0.09, 0.06, { ...DARK, emit: 1.7, group: G.PLACE + 2 });
    b.box(2.96, 3.44, -3.72, 1.98, 1.0, 0.14, { tint: '#1a1430' });
    s.add(
      2.96,
      3.94,
      -3.64,
      1.9,
      0.92,
      41,
      20,
      (c, w, h) => {
        c.fillStyle = '#12061c';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, VIO);
        ink.words(c, 'NEON', w / 2, 2, 1, '#ff7aa0');
        ink.words(c, '& NORI', w / 2, 11, 1, '#5ef0c8');
      },
      { group: G.SIGN, power: 1.9 },
    );
    b.box(5.9, 0, -5.35, 3.2, 3.3, 3.3, { tint: '#4f4a78', tex: 'corr' });
    b.box(5.9, 3.3, -5.35, 3.2, 0.18, 3.4, { tint: '#3a3558', tex: 'panel' });
    P.vending(b, s, 5.15, -3.25, '#c0203f');
    P.vending(b, s, 6.5, -3.25, '#1f6f8f');
    b.box(5.85, 2.4, -3.62, 2.5, 0.76, 0.12, { tint: '#1a1430' });
    s.add(
      5.85,
      2.78,
      -3.55,
      2.4,
      0.68,
      48,
      13,
      (c, w, h) => {
        c.fillStyle = '#0b0a18';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, MAG);
        ink.text(c, 'ゲーム', w / 2, 7, 11, '#ff7aa0');
      },
      { group: G.SIGN2, power: 1.8 },
    );
    b.cyl(POND[0], 3.48, POND[1], 0.95, 0.16, 12, { tint: '#3a3558', tex: 'tech' });
    b.cyl(POND[0], 3.64, POND[1], 0.8, 0.03, 12, { tint: '#14808a', emit: 0.5, group: G.SCREEN });

    // ---- street clutter
    b.box(-7.0, 0, 4.0, 0.18, 4.4, 0.18, { tint: '#5a5478' });
    b.box(-6.5, 4.3, 4.0, 1.3, 0.14, 0.3, { tint: '#5a5478' });
    b.box(-6.2, 4.23, 4.0, 0.7, 0.06, 0.22, { tint: '#d9e4ff', emit: 2.4 });
    for (const x of [-4.6, -2.6]) b.box(x, 0, 4.12, 0.15, 0.62, 0.15, { tint: '#ffcf3a', tex: 'hazard' });
    P.crate(b, -6.95, 2.35, 0.8, '#5a6fb0');
    P.crate(b, -6.95, 2.3, 0.6, '#c77b3a', 0.64, 0.3);
    P.bag(b, 4.5, -1.2, 0.5);
    P.crate(b, 4.55, -2.2, 0.6, '#5a6fb0', 0, 0.2);
    P.bike(b, 6.2, 0.9, Math.PI / 2 - 0.12, '#e0203a');
    b.box(6.6, 0, 3.4, 0.8, 0.03, 0.8, { tint: '#4b4a66', tex: 'grate' });
    b.cable([1.6, 8.0, -6.65], [5.2, 3.5, -6.2], 0.5, { n: 9 });
    P.bulbs(b, [1.7, 4.1, -2.9], [4.6, 3.6, -3.75], 0.35, 7);

    b.light(-5.7, 3.4, 0.7, AMB, 3.0, 6.5)
      .light(-3.6, 3.4, 0.7, AMB, 3.0, 6.5)
      .light(-1.2, 3.4, 0.7, '#ffb45e', 3.0, 6.5)
      .light(-3.4, 2.5, 3.7, '#ffb070', 2.6, 6);
    b.light(3.5, 7.2, 3.5, MAG, 9, 11)
      .light(3.3, 4.7, 3.3, MAG, 6, 9)
      .light(3.3, 2.2, -1.6, CY, 2.8, 5)
      .light(3.0, 2.2, -2.9, '#ff6a9a', 2.6, 4.5)
      .light(5.8, 1.5, -2.4, CY, 3.0, 5)
      .light(-6.2, 3.9, 4.0, '#a9b8ff', 5, 8)
      .light(5.3, 2.8, 2.2, '#b9c4ff', 2.6, 5.5);
    b.light(-0.4, 11.5, -2.5, CY, 5, 6)
      .light(-3.8, 13.2, -1.3, '#ff4fa0', 9, 9)
      .light(12, 10, -6, BLU, 56, 24, { soft: 0.8 })
      .light(-9, 11, 12, '#c04aff', 50, 24, { soft: 0.8 });
    b.light(1.6, 3.3, 3.7, '#fff', 7, 10, { stat: true })
      .light(-1.2, 11.4, 1.5, '#fff', 7, 8, { stat: true })
      .light(-3.4, 2.8, 1.0, '#fff', 2.2, 5, { stat: true });

    return {
      overview: true,
      view: { w: 20.9, h: 19.4, target: [0, 4.75, 0], focus: [0.2, 2.6, 1.2], yaw: 45, pitch: 29, yawRange: 44 },
      env: { wet: 0.85, gloss: 0, rain: 1, clip: 7.53 },
      desks,
      rest: BENCH.map((z) => ({ x: 4.3, z, ry: Math.PI / 2, drone: [5.0, 2.7, z] })),
      hermes: { x: -1.33, z: 0.75, ry: 0.72, job: 'tea' },
      windows,
      plates,
      doors: [
        { to: 'room', label: 'Enter Chrome & Tonic', at: [0.4, 1.4, 0], box: [-0.45, 0, -0.5, 1.2, 2.7, 0] },
        { to: 'alley', label: 'To Neon & Nori', at: [2.95, 1.6, -3.7], box: [1.8, 0, -4.1, 4.15, 4.4, -3.5] },
      ],
      /** The roof screen counts every job by status, with the most urgent status on the left. */
      board: {
        panel: board,
        draw(c, w, h, rows, mood, jobs) {
          const shown = STATUS_COLOR[mood] ? mood : 'idle';
          const col = STATUS_COLOR[shown];
          c.fillStyle = '#070b16';
          c.fillRect(0, 0, w, h);
          ink.frame(c, w, h, col);
          c.fillStyle = col;
          c.fillRect(34, 5, 1, h - 10);
          ink.bits(c, STATUS_ICON[shown], 6, 14, 3, col);
          const some = URGENT.map((k) => [k, jobs.filter((j) => j.status === k).length]).filter(([, n]) => n);
          if (!some.length) {
            ink.text(c, '休憩中', 63, 26, 14, '#7d8cff', 800);
            return;
          } // on a break
          const wide = some.length < 4;
          c.font = `800 ${wide ? 14 : 11}px ui-monospace, Menlo, Consolas, monospace`;
          c.textAlign = 'left';
          c.textBaseline = 'middle';
          const y0 = [20, 12, 4][Math.min(3, some.length) - 1];
          some.forEach(([k, n], i) => {
            const x = wide ? 46 : 38 + Math.floor(i / 3) * 27;
            const y = y0 + (i % 3) * 16;
            ink.bits(c, STATUS_ICON[k], x, y + 1, 1, STATUS_COLOR[k]);
            c.fillStyle = '#e4f4ff';
            c.fillText(String(n), x + (wide ? 13 : 10), y + 6);
          });
        },
      },
      /** Koi over the arcade: one per project, also when nobody works on it, and bigger with more jobs. */
      projects(list) {
        if (!list.length) return null;
        const shoal = new THREE.Group();
        shoal.position.set(POND[0], 0, POND[1]);
        shoal.userData.spin = 0.3;
        list.forEach(([, n], i) => {
          const fish = hologram(koi(PALETTE[(i + 2) % 6]), { swim: 0.9, power: 0.5, group: G.SCREEN });
          const a = i * 2.4;
          fish.scale.setScalar(0.4 + Math.min(9, n) * 0.02);
          fish.position.set(Math.cos(a) * 1.15, 4.75 + i * 0.55, -Math.sin(a) * 1.15);
          fish.rotation.y = a + Math.PI / 2;
          shoal.add(fish);
        });
        return shoal;
      },
      finish() {
        root.add(
          rain(320, [15, 15, 14]),
          steam([
            [6.6, 0, 3.4, '#8f7bff', 2.6],
            [-6.25, 1.8, 1.45, '#ffcf9a', 1.1],
            [0.6, 9.4, -2.5, '#6fa8ff', 1.2],
            [CUP[0], 9.9, CUP[1], '#ffe2c0', 2.4],
            [CUP[0] - 0.3, 9.9, CUP[1] + 0.3, '#ffe2c0', 1.9],
          ]),
          shaft(-6.2, 4.2, 4.0, 1.6, 4.2, '#a9b8ff', 0.11),
        );
        // Traffic runs while there is work under way; a car that is already here drives off when it stops.
        const cars = [
          ['#c0203f', 6.25, 1, 5.2],
          ['#1f6f8f', 5.15, -1, 4.1],
        ].map(([col, z, dir, pace], i) => {
          const cb = new Builder({ cell: 1 });
          const at = (x, y, dz, w, h, d, o) => cb.box(x * dir, y, dz, w, h, d, { ghost: true, ...o });
          at(0, 0.24, 0, 2.5, 0.42, 1.0, { tint: col, tex: 'panel' });
          at(-0.15, 0.66, 0, 1.35, 0.36, 0.86, { tint: '#1a2440', tex: 'glass' });
          at(-0.2, 1.02, 0, 1.0, 0.05, 0.8, { tint: col });
          at(0, 0.16, 0, 2.2, 0.06, 0.8, { tint: '#15121f' });
          at(0, 0.12, 0, 2.0, 0.04, 1.02, { tint: i ? MAG : CY, emit: 1.6 });
          for (const o of [-0.34, 0.34]) {
            at(1.25, 0.38, o, 0.04, 0.12, 0.22, { tint: '#eaf6ff', emit: 2.2 });
            at(-1.25, 0.4, o, 0.04, 0.1, 0.26, { tint: '#ff2a4a', emit: 2 });
          }
          const g = new THREE.Group();
          g.position.set(0, 0, z);
          g.updateMatrixWorld(true);
          g.add(cb.mesh(materials().base, { ...world, matrix: g.matrixWorld }));
          g.visible = false;
          root.add(g);
          return { g, dir, pace, x: 99, wait: i * 2.6 };
        });
        const tb = new Builder({ cell: 0.4 });
        tb.box(0.6, -0.04, 0, 1.36, 0.08, 0.08, { tint: '#8d93ad', bottom: true });
        tb.box(1.16, -1.0, 0, 0.025, 1.0, 0.025, { tint: '#e8e4ff', emit: 0.3 });
        tb.box(1.16, -0.42, 0, 0.2, 0.24, 0.03, { tint: '#22d0b8', emit: 0.5, lit: true, bottom: true });
        tb.box(1.16, -1.36, 0, 0.36, 0.36, 0.14, { tint: '#d8b98a', bottom: true });
        tb.box(1.16, -1.0, 0, 0.2, 0.07, 0.1, { tint: '#f6f1e6' });
        const bag = new THREE.Group();
        bag.position.set(...POST);
        bag.rotation.set(0, -Math.PI * 0.75, 0, 'YXZ');
        bag.updateMatrixWorld(true);
        bag.add(tb.mesh(materials().base, { ...world, matrix: bag.matrixWorld }));
        root.add(bag);
        let before = 0;
        let dips = 0;
        return {
          tick(t, dt, { busy }) {
            const step = Math.max(0, Math.min(0.2, t - before));
            before = t;
            if (busy || dips % 1 > 0.02) dips += step * 0.32;
            bag.rotation.z = 0.13 - 0.3 * Math.sin((dips % 1) * Math.PI) ** 2; // the tea bag goes in and out while there is work under way
            for (const c of cars) {
              if (c.x < 9) c.x += step * c.pace;
              else if (busy && (c.wait -= step) < 0) {
                c.x = -9;
                c.wait = 2.5 + ((t * 7) % 4);
              }
              c.g.visible = Math.abs(c.x) < 9;
              c.g.position.x = c.x * c.dir;
            }
          },
        };
      },
    };
  },
};
