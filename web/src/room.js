// Chrome & Tonic, the bar inside: five desks, and Hermes mixing drinks.
import * as THREE from 'three';
import { Builder, DESKS, G, ICON, ink } from './kit.js';
import { Panel, hologram, materials, shaft, steam } from './engine.js';
import { AMB, BLU, CY, MAG, P, PALETTE, TOP, VIO, YEL, floorCable, slab } from './props.js';
import { names } from './place.js';
import { VIEW } from './views.js';

// Chair position, and whether the desk is on the chair's left (facing the window) or behind it (facing the bar).
const SEATS = [
  [4.3, 1.7, false],
  [-3.9, 0.2, true],
  [-3.9, 3.6, true],
  [0.3, 5.3, false],
  [4.3, 5.0, false],
];
const CAFE = 5.35;
const BACK = -3.9; // where the two ways out are, along the left wall
const STOOLS = [-3.0, -1.4, 0.2, 1.8];
const BALL = [-1.75, 4.8, -0.45, 0.5]; // the mirror ball: x, y, z and its radius

export const room = {
  seed: 44,
  skyPower: 0.4,
  design({ b, f, s, r, root, world, screen }) {
    // ---- shell
    slab(b, 15.6, 13.6);
    f.box(0, -0.1, 0, 15, 0.1, 13, { tint: '#5d5790', tex: 'paver', skip: TOP });
    f.box(-0.4, -0.085, 1.3, 4.6, 0.1, 4.6, { tint: '#6a3b8f', tex: 'tile', skip: TOP });
    const W = { tint: '#5b5384', tex: 'concrete' };
    b.box(0, 0, -6.65, 15.6, 5.4, 0.3, W);
    b.box(-7.65, 0, 0, 0.3, 5.4, 13.6, W);
    b.box(0, 0, -6.45, 15, 1.1, 0.1, { tint: '#1f6f7a', tex: 'tile' });
    b.box(-7.45, 0, 0, 0.1, 1.1, 13, { tint: '#1f6f7a', tex: 'tile' });
    b.box(0, 5.4, -6.65, 15.8, 0.12, 0.5, { tint: '#3a3558', tex: 'panel' });
    b.box(-7.65, 5.4, 0, 0.5, 0.12, 13.8, { tint: '#3a3558', tex: 'panel' });
    b.box(0, 5.0, -6.42, 15, 0.07, 0.06, { tint: MAG, emit: 1.5, group: G.SIGN });
    b.box(-7.42, 5.0, 0, 0.06, 0.07, 13, { tint: CY, emit: 1.4, group: G.SIGN2 });

    // ---- bar
    const chrome = { tint: '#b9c4dc', tex: 'panel' };
    const top = { tint: '#4a3a74', tex: 'glass' };
    b.box(-1, 0, -3.3, 8.4, 1.02, 0.7, chrome);
    b.box(-1, 1.02, -3.25, 8.7, 0.1, 1.0, top);
    b.box(-1, 0.86, -2.93, 8.4, 0.05, 0.03, { tint: MAG, emit: 1.8, group: G.SIGN });
    b.box(-1, 0, -2.93, 8.4, 0.09, 0.04, { tint: CY, emit: 0.9, group: G.SIGN2 });
    b.box(3, 0, -4.7, 0.7, 1.02, 2.2, chrome);
    b.box(3, 1.02, -4.7, 0.9, 0.1, 2.3, top);
    b.box(-1.6, 1.4, -6.42, 6.6, 2.3, 0.06, { tint: '#b56a3a', tex: 'plank' });
    for (const y of [1.6, 2.3, 3.0]) {
      b.box(-1.6, y, -6.22, 6.6, 0.08, 0.45, { tint: '#6b3f28', tex: 'plank' });
      P.bottles(b, -4.7, 1.6, y + 0.08, -6.22, r);
      b.box(-1.6, y - 0.05, -6.0, 6.6, 0.04, 0.03, { tint: AMB, emit: 1.6, group: G.WARM });
    }
    // tonic on tap, an ice bucket and drinks that glow
    for (const x of [-4.4, -3.6]) b.cyl(x, 1.12, -3.4, 0.08, 0.62, 6, chrome);
    b.box(-4, 1.7, -3.4, 1.15, 0.18, 0.2, chrome);
    b.box(-4, 1.12, -3.12, 1.1, 0.04, 0.36, { tint: '#3a3558', tex: 'grate' });
    [CY, MAG, AMB].forEach((tint, i) => {
      const x = -4.35 + i * 0.35;
      b.box(x, 1.5, -3.27, 0.07, 0.2, 0.07, chrome);
      b.box(x, 1.88, -3.4, 0.09, 0.3, 0.09, { tint, emit: 0.9, lit: true, group: G.SIGN2 });
    });
    b.cyl(2.75, 1.12, -4.0, 0.2, 0.26, 8, chrome);
    for (const [x, z] of [
      [2.68, -4.05],
      [2.82, -3.95],
      [2.76, -4.08],
    ])
      b.box(x, 1.36, z, 0.1, 0.09, 0.1, { tint: '#bfefff', emit: 0.6, rot: [0.3, 0.5, 0.2] });
    b.box(2.88, 1.3, -4.02, 0.1, 0.34, 0.1, { tint: '#1f8f6a', rot: [0, 0, -0.3] });
    [
      [2.35, -3.1, CY],
      [2.72, -3.3, MAG],
      [3.0, -3.02, AMB],
      [-2.3, -3.0, MAG],
      [-1.7, -2.95, CY],
      [1.5, -3.0, '#5ef08a'],
    ].forEach(([x, z, tint]) => P.cocktail(b, x, 1.12, z, tint, 1.15));
    STOOLS.forEach((x, i) => P.stool(b, x, -2.3, 0.68, i === 2 ? '#22a89c' : '#b3122f'));
    for (const x of [-3.2, -1.0, 1.2]) {
      b.box(x, 3.5, -3.2, 0.04, 1.9, 0.04, { tint: '#1a1626' });
      b.cyl(x, 3.2, -3.2, 0.34, 0.3, 8, { tint: '#d8785a' });
      b.box(x, 3.13, -3.2, 0.34, 0.07, 0.34, { tint: '#ffe2ae', emit: 2.2, group: G.WARM });
    }

    // ---- walls: the name in neon, skyline, call sign, order board
    s.add(
      -2.85,
      4.4,
      -6.39,
      6.3,
      0.78,
      163,
      20,
      (c, w) => ink.words(c, 'CHROME & TONIC', w / 2, 3, 2, ['#ff5f90', '#ffb45e', CY]),
      { group: G.SIGN, power: 2.3 },
    );
    b.box(-7.46, 4.38, 1.1, 0.06, 0.6, 4.7, { tint: '#1a1430' });
    s.add(-7.42, 4.68, 1.1, 4.6, 0.56, 78, 11, (c, w) => ink.words(c, "FIXER'S BOOTH", w / 2, 2, 1, ['#ff4a7d', CY]), {
      ry: Math.PI / 2,
      group: G.SIGN,
      power: 2.1,
    });
    b.box(3.55, 2.15, -6.4, 2.7, 2.35, 0.1, { tint: '#1a1430' });
    const board = new Panel(80, 68, { power: 1.25 });
    const bp = board.plane(2.55, 2.17);
    bp.position.set(3.55, 3.32, -6.33);
    root.add(bp);
    b.box(-7.5, 1.35, 1.1, 0.14, 3, 5.2, { tint: '#2b2547' });
    s.add(
      -7.41,
      2.85,
      1.1,
      4.9,
      2.7,
      98,
      54,
      (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#160a3a');
        g.addColorStop(0.7, '#6a1a7a');
        g.addColorStop(1, '#ff3f7a');
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        for (let l = 0; l < 3; l++)
          for (let x = -4; x < w;) {
            const bw = (7 + r() * 12) | 0;
            const bh = (12 + r() * (38 - l * 9)) | 0;
            c.fillStyle = ['#3a1f6e', '#241448', '#120a28'][l];
            c.fillRect(x, h - bh, bw, bh);
            for (let i = 0; i < (bw * bh) / 16; i++)
              if (r() < 0.42) {
                c.fillStyle = [CY, MAG, '#ffd27a', '#8f7bff'][(r() * 4) | 0];
                c.fillRect(x + 1 + ((r() * (bw - 2)) | 0), h - bh + 2 + ((r() * (bh - 3)) | 0), 1, 1);
              }
            x += bw + 1;
          }
        c.fillStyle = 'rgba(190,220,255,.75)';
        for (let i = 0; i < 46; i++) c.fillRect((r() * w) | 0, (r() * h) | 0, 1, (2 + r() * 3) | 0);
      },
      { ry: Math.PI / 2, group: G.ON, power: 0.85 },
    );
    for (const z of [-0.6, 1.1, 2.8]) b.box(-7.36, 1.4, z, 0.08, 2.9, 0.08, { tint: '#2b2547' });
    b.box(-7.36, 2.8, 1.1, 0.08, 0.08, 5, { tint: '#2b2547' });
    b.box(-7.25, 1.25, 1.1, 0.5, 0.12, 5.4, { tint: '#8d87ad', tex: 'concrete' });
    s.add(
      -7.4,
      3.5,
      -5.65,
      1.6,
      1.6,
      30,
      30,
      (c, w, h) => {
        ink.text(c, '酒', w / 2, h / 2 + 1, 27, '#ff4a7d', 800);
      },
      { ry: Math.PI / 2, group: G.SIGN, power: 2.4 },
    );
    b.box(1.35, 4.02, -6.38, 1.5, 0.85, 0.1, { tint: '#1a1430' });
    s.add(
      1.35,
      4.44,
      -6.31,
      1.4,
      0.76,
      28,
      15,
      (c, w, h) => {
        c.fillStyle = YEL;
        c.fillRect(0, 0, w, h);
        ink.text(c, '呼出', 10, 8, 11, '#17110a', 800);
        ink.bits(c, ICON.bang, 19, 4, 1, '#17110a');
      },
      { group: G.ALERT, power: 1.9 },
    );

    // ---- ways out: through a curtain to the café, and under the shutter to the alley
    const turned = { ry: Math.PI / 2 };
    const wood = { tint: '#c07a44', tex: 'plank' };
    const steel = { tint: '#8d93ad', tex: 'panel' };
    for (const o of [-0.87, 0.87]) b.box(-7.36, 0, CAFE + o, 0.3, 2.62, 0.2, wood);
    b.box(-7.34, 2.62, CAFE, 0.4, 0.16, 2.1, wood);
    b.box(-7.3, 0, CAFE, 0.36, 0.07, 1.54, { tint: '#6b3f28', tex: 'plank' });
    f.box(-6.6, -0.085, CAFE, 0.95, 0.1, 1.5, { tint: '#2a9c80', tex: 'tile', skip: TOP });
    s.add(-7.385, 1.33, CAFE, 1.54, 2.56, 34, 56, VIEW.cafe, { ...turned, group: G.WARM, power: 1.35 });
    P.noren(s, -7.2, 2.12, CAFE, 1.54, 1.0, '#1f8f76', '#fff3d8', '茶', { ...turned, group: G.WARM, power: 1.1 });
    b.box(-7.45, 2.84, CAFE + 0.12, 0.12, 0.66, 2.1, { tint: '#1a1430' });
    s.add(
      -7.38,
      3.17,
      CAFE + 0.12,
      2.0,
      0.6,
      58,
      18,
      (c, w, h) => {
        c.fillStyle = '#081018';
        c.fillRect(0, 0, w, h);
        ink.words(c, 'THE', w / 2, 1, 1, '#5ef0c8');
        ink.words(c, 'STEEP END', w / 2, 10, 1, '#ffb45e');
      },
      { ...turned, group: G.SIGN2, power: 1.9 },
    );
    P.lantern(b, -7.05, 2.6, CAFE - 1.12, '#ffc070', 1.1);
    for (const o of [-0.9, 0.9]) {
      b.box(-7.36, 0, BACK + o, 0.3, 2.5, 0.18, steel);
      b.box(-7.2, 0.05, BACK + o, 0.03, 2.35, 0.05, { tint: '#ff4a3a', emit: 1.4, group: G.SIGN });
    }
    b.box(-7.29, 2.44, BACK, 0.44, 0.4, 2.1, steel);
    b.box(-7.34, 2.02, BACK, 0.1, 0.46, 1.62, { tint: '#b9c4dc', tex: 'shutter' });
    b.box(-7.33, 1.94, BACK, 0.14, 0.09, 1.62, { tint: '#ffcf3a', tex: 'hazard' });
    s.add(-7.385, 1.0, BACK, 1.62, 2.1, 44, 60, VIEW.alley, { ...turned, group: G.TOWN, power: 1.9 });
    for (const o of [-1.16, 1.16]) P.lantern(b, -7.1, 2.5, BACK + o, '#ff4a3a');
    b.box(-7.45, 2.92, BACK, 0.12, 0.86, 1.78, { tint: '#1a1430' });
    s.add(
      -7.38,
      3.35,
      BACK,
      1.7,
      0.8,
      41,
      20,
      (c, w, h) => {
        c.fillStyle = '#12061c';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, VIO);
        ink.words(c, 'NEON', w / 2, 2, 1, '#ff7aa0');
        ink.words(c, '& NORI', w / 2, 11, 1, '#5ef0c8');
      },
      { ...turned, group: G.SIGN, power: 1.9 },
    );
    b.box(-7.45, 4.0, BACK, 0.12, 0.5, 1.5, { tint: '#1a1430' });
    s.add(
      -7.38,
      4.25,
      BACK,
      1.42,
      0.44,
      45,
      14,
      (c, w, h) => {
        c.fillStyle = '#0f9c5a';
        c.fillRect(0, 0, w, h);
        ink.text(c, '非常口', 28, 7.5, 11, '#ffffff', 800);
        ink.bits(
          c,
          ['....##..', '....##..', '..###...', '.#.##.#.', '...####.', '...##...', '..#..##.', '.#....#.', '#.......'],
          2,
          3,
          1,
          '#ffffff',
        );
      },
      { ...turned, group: G.ON, power: 1 },
    ); // the sign for an emergency exit

    for (const [y, z, i] of [
      [2.67, CAFE, 0],
      [2.6, BACK, 2],
    ])
      b.box(-7.09, y, z, 0.06, 0.08, 1.8, { tint: '#0d0a18', glow: '#ffffff', emit: 1.6, group: G.PLACE + i }); // how things stand behind each door

    // ---- desks
    const desks = SEATS.map(([x, z, side], i) => {
      const at = (u, v) => (side ? [x - u, z + v] : [x + v, z - u]);
      const dim = (u, v) => (side ? [u, v] : [v, u]);
      const ry = side ? Math.PI / 2 : 0;
      const own = { group: G.DESK + i };
      const [dx, dz] = at(1.15, 0);
      const [w1, d1] = dim(0.95, 2.5);
      b.box(dx, 0, dz, w1, 0.9, d1, { tint: '#3a3558', tex: 'tech' });
      b.box(dx, 0.9, dz, w1 + 0.1, 0.07, d1 + 0.1, { tint: '#8d87ad', tex: 'panel' });
      const [ex, ez] = at(0.66, 0);
      const [w2, d2] = dim(0.03, 2.5);
      b.box(ex, 0.8, ez, w2, 0.05, d2, { tint: '#0d0a18', glow: '#ffffff', emit: 1.5, ...own });
      for (const [v, a, w] of [
        [-0.82, 0.35, 0.72],
        [0, 0, 0.95],
        [0.82, -0.35, 0.72],
      ]) {
        const [px, pz] = at(1.28 - Math.abs(v) * 0.16, v);
        const q = ry + a;
        const c = Math.cos(q);
        const n = Math.sin(q);
        b.box(px - n * 0.1, 0.97, pz - c * 0.1, w + 0.12, 0.74, 0.14, {
          tint: '#3a3558',
          tex: 'panel',
          rot: [-0.08, q, 0],
          ghost: true,
        });
        screen(i, px, 1.34, pz, w, 0.62, q, -0.08);
      }
      const [kx, kz] = at(0.88, 0);
      const [w3, d3] = dim(0.24, 0.8);
      b.box(kx, 0.97, kz, w3, 0.05, d3, { tint: '#d8deee', tex: 'grate' });
      b.box(x, 0.45, z, 0.72, 0.14, 0.72, { tint: '#b3122f', tex: 'panel' });
      b.cyl(x, 0, z, 0.12, 0.45, 6, { tint: '#8d93ad' });
      b.box(x, 0, z, 0.7, 0.07, 0.7, { tint: '#4b4a66' });
      b.light(dx, 1.9, dz, i % 2 ? CY : MAG, 1.7, 4);
      return { x, z, ry: side ? -Math.PI / 2 : Math.PI, drone: [x, 2.6, z] };
    });
    // Lit floor cables from the servers to each desk, in the desk's status colour.
    [
      [
        [4.9, -5.5],
        [4.9, 0.05],
      ],
      [
        [4.5, -5.5],
        [4.5, -1.4],
        [-5.05, -1.4],
        [-5.05, -1.1],
      ],
      [
        [4.3, -5.5],
        [4.3, -1.65],
        [-5.95, -1.65],
        [-5.95, 3.6],
        [-5.55, 3.6],
      ],
      [
        [4.7, -5.5],
        [4.7, -1.0],
        [2.3, -1.0],
        [2.3, 4.15],
        [1.6, 4.15],
      ],
      [
        [5.1, -5.5],
        [5.1, -2.3],
        [6.1, -2.3],
        [6.1, 3.85],
        [5.6, 3.85],
      ],
    ].forEach((path, i) => floorCable(b, i, path));
    b.box(-7.38, 3.45, 4.0, 0.2, 0.75, 0.9, { tint: '#3a3558', tex: 'tech' });
    b.box(6.2, 4.35, -6.4, 1.2, 0.6, 0.2, { tint: '#3a3558', tex: 'tech' });
    [
      ['#b3122f', 0, 0.9],
      ['#1f8f8a', 0.35, 1.3],
      ['#5a2fd0', -0.35, 1.7],
    ].forEach(([tint, o, sag]) => {
      b.cable([-7.3, 3.6, 4.0 + o * 0.7], [-5.4, 1.4, 3.6 + o], sag * 0.7, { n: 12, t: 0.065, tint });
      b.cable([6.2 + o, 4.3, -6.35], [4.3 + o, 1.4, 0.2], sag, { n: 12, t: 0.065, tint });
    });

    // ---- table, servers, token tank, clutter
    b.cyl(0.2, 0, 1.4, 0.75, 0.7, 10, { tint: '#3a3558', tex: 'tech' });
    b.cyl(0.2, 0.7, 1.4, 1.05, 0.12, 10, { tint: '#8d93ad', tex: 'panel' });
    b.cyl(0.2, 0.82, 1.4, 0.9, 0.02, 10, { tint: '#14808a', emit: 0.5, group: G.SCREEN });
    for (const x of [5.2, 6.35]) P.rack(b, x, -5.95, r);
    P.tank(b, 6.4, 0.15, -3.4, 0.62);
    b.cable([6.4, 2.9, -3.4], [5.2, 2.8, -5.6], 0.4, { t: 0.08, tint: '#b3122f' });
    {
      const [x, z] = [6.65, 4.9];
      const violet = { tint: '#5a2fd0', tex: 'panel' };
      b.box(x, 0, z, 1.1, 1.0, 0.9, violet);
      b.box(x, 1.0, z - 0.15, 1.1, 1.2, 0.6, violet);
      screen(DESKS, x, 1.55, z + 0.16, 0.85, 0.65, 0, 0);
      b.box(x, 1.0, z + 0.15, 1.0, 0.06, 0.6, { tint: MAG, emit: 0.9 });
      b.box(x, 2.05, z + 0.13, 1.0, 0.14, 0.1, { tint: AMB, emit: 0.8 });
    } // an arcade machine
    P.crate(b, 6.85, 3.6, 0.8, '#5a6fb0', 0, 0.2);
    for (let i = 0; i < 26; i++)
      b.box(-6.9 + r() * 0.8, 0.55 + r() * 1.3, -5.9 + r() * 0.8 - 0.1, 0.26, 0.26, 0.26, {
        tint: r() < 0.5 ? '#1f9c8a' : '#2fc7a0',
      });
    b.box(-6.6, 0, -5.7, 0.6, 0.55, 0.6, { tint: '#b3122f', tex: 'panel' });

    b.light(-3.2, 2.9, -3.0, AMB, 3.4, 6)
      .light(-1.0, 2.9, -3.0, AMB, 3.4, 6)
      .light(1.2, 2.9, -3.0, AMB, 3.4, 6)
      .light(-1.6, 2.6, -5.2, AMB, 2.6, 5);
    b.light(-6.2, 3.3, -4.0, MAG, 5, 7)
      .light(-6.0, 2.9, 1.1, '#c44dff', 6, 8)
      .light(0.2, 1.9, 1.4, CY, 2.4, 5)
      .light(5.8, 2.2, -4.4, CY, 3.2, 6)
      .light(3.4, 3.0, -5.2, CY, 1.8, 4);
    b.light(-6.3, 1.7, CAFE, AMB, 3.6, 5).light(-6.2, 1.2, BACK, '#ff7a8a', 2.2, 4.5);
    b.light(9, 9, 1, BLU, 30, 22, { soft: 0.8 }).light(0, 9, 10, '#c04aff', 32, 22, { soft: 0.8 });
    b.light(0.4, 4.2, -4.6, '#fff', 6, 9, { stat: true })
      .light(-3.4, 3.6, 2.4, '#fff', 4, 7, { stat: true })
      .light(3.8, 3.6, 3.0, '#fff', 4, 7, { stat: true });

    return {
      view: { w: 21.6, h: 17, target: [0.1, 2.15, 0.1], focus: [0.1, 1.6, 0.6], yaw: 45, pitch: 31, yawRange: 38 },
      env: { wet: 0, gloss: 0.2, rain: 0, clip: 99 },
      desks,
      rest: STOOLS.map((x) => ({ x, z: -2.3, ry: Math.PI, seat: 0.09, drone: [x, 2.7, -2.3] })),
      hermes: { x: -1.0, z: -4.25, ry: 0.45, job: 'bar' },
      doors: [
        {
          to: 'street',
          label: 'To The Steep End',
          at: [-7.2, 1.4, CAFE],
          box: [-7.6, 0, CAFE - 1.05, -6.95, 3.5, CAFE + 1.05],
        },
        {
          to: 'alley',
          label: 'Out to Neon & Nori',
          at: [-7.2, 1.3, BACK],
          box: [-7.6, 0, BACK - 1.0, -6.95, 3.8, BACK + 1.0],
        },
      ],
      board: {
        panel: board,
        draw(c, w, h, rows) {
          c.fillStyle = '#081414';
          c.fillRect(0, 0, w, h);
          ink.frame(c, w, h, CY);
          ink.text(c, '注文', w / 2, 10, 13, '#ffb45e', 800);
          c.fillStyle = '#1f5a5c';
          c.fillRect(4, 18, w - 8, 1);
          names(c, rows, 5, 22, 9, 5);
        },
      },
      /** The table shows one tower per project, taller with more jobs. */
      projects(list) {
        if (!list.length) return null;
        const v = [];
        list.forEach(([, n], i) => {
          const a = (i * Math.PI) / 3;
          const h = Math.min(11, 2 + n);
          for (let y = 0; y < h; y++)
            for (const [k, l] of [
              [0, 0],
              [1, 0],
              [0, 1],
              [1, 1],
            ])
              v.push([
                Math.cos(a) * 0.5 + k * 0.13 - 0.06,
                y * 0.14,
                Math.sin(a) * 0.5 + l * 0.13 - 0.06,
                0.11,
                PALETTE[i],
              ]);
        });
        const city = hologram(v, { power: 0.5, group: G.SCREEN });
        city.position.set(0.2, 0.98, 1.4);
        return city;
      },
      finish() {
        root.add(
          steam([
            [-4.0, 1.2, -3.1, '#4fb8ff', 0.7],
            [2.7, 1.45, -3.6, '#6fd8ff', 0.7],
          ]),
          ...[-3.2, -1.0, 1.2].map((x) => shaft(x, 3.15, -3.2, 0.95, 2.1, '#ffb45e', 0.13, G.WARM)),
        );

        // Drinks go round on the rail, one for each job that is running.
        const rails = [
          [
            [-4.1, 3.85, -3.5],
            [-4.1, 3.85, 3.4],
          ],
          [
            [2.7, 3.85, -3.0],
            [2.7, 3.85, 0.9],
            [4.3, 3.85, 0.9],
          ],
        ];
        const rb = new Builder({ cell: 9 });
        for (const p of rails) for (let i = 1; i < p.length; i++) rb.beam(p[i - 1], p[i], 0.07, { tint: '#8d93ad' });
        root.add(rb.mesh(materials().base, world));
        const drink = (tint) => {
          const p = new Panel(16, 20, { power: 1.2 });
          p.draw((c, w, h) => {
            c.fillStyle = '#4b4a66';
            c.fillRect(0, 0, 1, h - 2);
            c.fillRect(w - 1, 0, 1, h - 2);
            c.fillRect(0, 0, w, 1);
            c.fillStyle = '#8d93ad';
            c.fillRect(0, h - 3, w, 2);
            ink.bits(c, ICON.cocktail, 3, 8, 1, '#aeb9d0');
            c.fillStyle = tint;
            c.fillRect(5, 9, 6, 1);
            c.fillRect(6, 10, 4, 1);
            c.fillRect(7, 11, 2, 1);
            c.fillStyle = YEL;
            c.fillRect(11, 5, 2, 3);
          });
          return p;
        };
        const along = (p, d) => {
          for (let i = 1; i < p.length; i++) {
            const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][2] - p[i - 1][2]);
            if (d <= l)
              return [p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * d) / l, p[i - 1][2] + ((p[i][2] - p[i - 1][2]) * d) / l];
            d -= l;
          }
          return [p.at(-1)[0], p.at(-1)[2]];
        };
        const drinks = [
          [0, 0, MAG],
          [1, 1.5, CY],
          [0, 3.4, AMB],
        ].map(([k, o, tint]) => {
          const t = drink(tint).plane(0.62, 0.78);
          t.rotation.y = Math.PI / 4;
          root.add(t);
          return { t, p: rails[k], o, L: k ? 5.5 : 6.9 };
        });
        // The mirror ball, and the specks of light it throws on the floor.
        const mb = new Builder({ cell: 1 });
        const shine = [CY, MAG, '#ffffff', AMB, '#8f7bff'];
        for (let i = -3; i <= 3; i++) {
          const a = (i * Math.PI) / 7.6;
          const k = Math.cos(a) * BALL[3];
          const n = Math.max(5, Math.round(12 * Math.cos(a)));
          for (let j = 0; j < n; j++) {
            const q = ((j + (i & 1) / 2) / n) * Math.PI * 2;
            const lit = (i * 5 + j * 3 + 21) % 7 < 2;
            mb.box(
              Math.cos(q) * k,
              Math.sin(a) * BALL[3] - 0.09,
              -Math.sin(q) * k,
              0.07,
              0.18,
              2 * k * Math.tan(Math.PI / n) * 0.9,
              {
                tint: lit ? shine[(i + j + 5) % 5] : '#cfd8ee',
                tex: 'panel',
                rot: [0, q, a],
                bottom: true,
                ...(lit ? { emit: 1.5, group: G.SIGN } : { emit: 0.1, lit: true }),
              },
            );
          }
        }
        mb.box(0, BALL[3] - 0.04, 0, 0.2, 0.1, 0.2, { tint: '#3a3558' });
        mb.box(0, BALL[3], 0, 0.04, 5.45 - BALL[1] - BALL[3], 0.04, { tint: '#1a1626' });
        const ball = new THREE.Group();
        ball.position.set(...BALL.slice(0, 3));
        ball.updateMatrixWorld(true);
        ball.add(mb.mesh(materials().base, { ...world, matrix: ball.matrixWorld }));
        root.add(ball);
        const specks = hologram(
          Array.from({ length: 34 }, (_, i) => {
            const q = i * 2.4;
            const d = 1.2 + 4.4 * Math.sqrt(i / 34);
            return [Math.cos(q) * d, 0, Math.sin(q) * d, 0.24 + (i % 3) * 0.07, shine[i % 5]];
          }),
          { power: 2, group: G.SIGN },
        );
        specks.position.set(BALL[0], 0.03, BALL[2]);
        specks.scale.y = 0.05;
        root.add(specks);
        let run = 0;
        let before = 0;
        let spin = 0;
        return {
          tick(t, dt, { working, busy }) {
            run += dt * (working ? 0.9 : 0);
            drinks.forEach((x, i) => {
              x.t.visible = i < working;
              const [px, pz] = along(x.p, (run + x.o) % x.L);
              x.t.position.set(px, 3.42, pz);
              x.t.rotation.z = Math.sin(t * 2 + x.o) * 0.06;
            });
            spin += Math.max(0, Math.min(0.2, t - before)) * (busy ? 0.5 : 0.08);
            before = t;
            ball.rotation.y = spin;
            specks.rotation.y = -spin * 0.6;
          },
        };
      },
    };
  },
};
