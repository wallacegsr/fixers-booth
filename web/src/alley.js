// Neon & Nori, the ramen and sushi place in the alley: a counter under the elevated line, capsule rooms, and a shrine full of servers.
import * as THREE from 'three';
import { Builder, G, ICON, ink, rng } from './kit.js';
import { Panel, U, hologram, materials, rain, steam } from './engine.js';
import { STATUS_COLOR, STATUS_ICON } from './cast.js';
import { AMB, BLU, CY, MAG, P, PALETTE, TOP, VIO, YEL, floorCable, slab } from './props.js';
import { names } from './place.js';
import { VIEW } from './views.js';

const STOOLS = [0.35, null, -1.35, 2.05, -3.05]; // counter seats from the middle outwards; the second desk is the shrine
const POT = [-0.45, -0.47];
const BELT = [-3.6, 2.65, 1.45, -1.04];
const RAMEN = [2.5, 4.3, -1.0]; // the noodle pot, the sushi belt (from, to, height, depth) and the big bowl
const GATE = 5.72;
const DOWN = [-5.12, 4.1]; // the way out to the street, and at the other end the stairs down to the bar, in the front of the capsule rooms
const SHRINE = [6.05, 1.8];
const BENCH = [2.2, 3.25, 4.3];

export const alley = {
  seed: 77,
  skyPower: 0.44,
  design(kit) {
    const { b, f, s, r, root, world } = kit;
    slab(b, 14, 12);
    f.box(0, -0.1, 0, 14, 0.1, 12, { tint: '#5a5580', tex: 'asphalt', skip: TOP });
    f.box(-0.45, -0.085, 0.75, 7.4, 0.1, 2.7, { tint: '#7d78a6', tex: 'paver', skip: TOP });
    f.box(0, -0.085, 5.6, 14, 0.1, 0.45, { tint: '#4b4a66', tex: 'grate', skip: TOP });

    // ---- towers, stepped so the back corner stays low and the picture stays close
    [
      [-5.5, 3, 8.6, '#4f4a78', 'concrete'],
      [-2.1, 3.8, 9.7, '#5b4a78', 'brick'],
      [1.7, 3.8, 10.9, '#46507e', 'corr'],
      [5.3, 3.4, 12.3, '#55487f', 'concrete'],
    ].forEach(([x, w, h, tint, tex], i) => {
      b.box(x, 0, -5.4, w, h, 1.2, { tint, tex, cell: 0.7 });
      b.box(x, h, -5.4, w + 0.1, 0.18, 1.3, { tint: '#3a3558', tex: 'panel' });
      for (let y = 6.75; y < h - 1.25; y += 1.75)
        for (const o of [-0.85, 0.85])
          P.window(
            b,
            x + o,
            y,
            -4.8,
            1.05,
            1.0,
            'z',
            G.TOWN,
            PALETTE[(i * 2 + (o > 0 ? 1 : 0) + Math.floor(y)) % 6],
            r,
            r() < 0.62 ? 0.8 : 0.04,
          );
    });
    b.box(-2.1, 9.88, -5.4, 0.1, 1.2, 0.1, { tint: '#aeb9d0' });
    b.box(-2.1, 11.08, -5.4, 0.15, 0.15, 0.15, { tint: MAG, emit: 2.5, group: G.BLINK });
    P.ac(b, 0.9, 11.08, -5.3, false);
    P.ac(b, 2.6, 11.08, -5.4, false);

    // ---- elevated line
    b.box(0, 5.5, -3.2, 14, 0.42, 3, { tint: '#5b5384', tex: 'concrete' });
    for (const z of [-1.72, -4.68]) b.box(0, 5.92, z, 14, 0.36, 0.14, { tint: '#8d87ad', tex: 'panel' });
    b.box(0, 5.6, -1.66, 14, 0.07, 0.04, { tint: MAG, emit: 1.3, group: G.SIGN2 });
    for (const z of [-2.6, -3.8]) b.box(0, 5.92, z, 14, 0.07, 0.1, { tint: '#aeb9d0' });
    for (const x of [-5.2, 4.1]) {
      b.box(x, 0, -3.3, 1.0, 5.5, 1.4, { tint: '#6a6394', tex: 'concrete' });
      b.box(x, 4.9, -3.2, 1.6, 0.6, 2.6, { tint: '#6a6394', tex: 'concrete' });
      b.box(x, 0.3, -2.58, 1.02, 0.7, 0.04, { tint: '#ffcf3a', tex: 'hazard' });
    }

    // ---- stall
    b.box(-0.45, 0, -2.6, 7.1, 3.6, 0.16, { tint: '#b56a3a', tex: 'plank' });
    b.box(-4.0, 0, -1.85, 0.16, 3.6, 1.5, { tint: '#8a4b2c', tex: 'plank' });
    for (const y of [1.35, 1.95, 2.55]) {
      b.box(-0.45, y, -2.36, 6.5, 0.07, 0.32, { tint: '#6b3f28', tex: 'plank' });
      P.bowls(b, -3.5, 2.7, y + 0.07, -2.36, r);
      b.box(-0.45, y - 0.04, -2.2, 6.5, 0.035, 0.03, { tint: AMB, emit: 1.6, group: G.WARM });
    }
    b.box(-0.45, 0, -0.75, 6.9, 1.0, 0.5, { tint: '#8a4b2c', tex: 'plank' });
    b.box(-0.45, 1.0, -0.68, 7.1, 0.09, 0.85, { tint: '#d8935a', tex: 'plank' });
    for (const x of [-3.95, 3.05]) b.box(x, 0, -1.05, 0.16, 3.75, 0.16, { tint: '#6b3f28', tex: 'plank' });
    b.box(-0.45, 3.85, -1.8, 7.6, 0.14, 2.0, { tint: '#c0445a', tex: 'corr', rot: [0.12, 0, 0] });
    b.box(-1.25, 4.45, -0.78, 5.95, 0.8, 0.12, { tint: '#1a1430' });
    for (const x of [-3.7, -1.25, 1.2]) b.box(x, 3.85, -0.8, 0.1, 0.65, 0.1, { tint: '#8d93ad' });
    b.box(-0.45, 3.72, -0.76, 7.5, 0.06, 0.05, { tint: MAG, emit: 1.5, group: G.SIGN });
    s.add(
      -1.25,
      4.85,
      -0.71,
      5.85,
      0.73,
      152,
      19,
      (c, w, h) => {
        c.fillStyle = '#12061c';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, MAG);
        ink.words(c, 'NEON & NORI', w / 2, 3, 2, ['#ff7aa0', '#ffb45e', '#5ef0c8']);
        ink.bits(c, ICON.ramen, 2, 5, 1, '#ffb45e');
        ink.bits(c, ICON.sushi, w - 12, 5, 1, '#ff8a6a');
      },
      { group: G.SIGN, power: 1.7 },
    );
    // the noodle pot on its burner, a bowl and a lucky cat
    b.cyl(POT[0], 1.09, POT[1], 0.23, 0.06, 8, { tint: '#ff7a2a', emit: 1.2, group: G.WARM });
    b.cyl(POT[0], 1.15, POT[1], 0.24, 0.32, 8, { tint: '#aeb9d0', tex: 'panel' });
    b.cyl(POT[0], 1.47, POT[1], 0.2, 0.015, 8, { tint: '#ffe2ae', emit: 0.5, lit: true, group: G.WARM });
    for (const [x, z] of [[-2.2, -0.42]]) {
      b.box(x, 1.09, z, 0.26, 0.13, 0.26, { tint: '#d9304a' });
      b.box(x, 1.22, z, 0.2, 0.02, 0.2, { tint: '#ffd9a0', emit: 0.25, lit: true });
    }
    {
      const x = 2.8;
      const z = -0.5;
      const fur = { tint: '#f3efe6' };
      b.box(x, 1.09, z, 0.28, 0.3, 0.22, fur);
      b.box(x, 1.39, z + 0.01, 0.26, 0.2, 0.2, fur);
      for (const o of [-0.09, 0.09]) b.box(x + o, 1.59, z, 0.07, 0.07, 0.07, { tint: MAG });
      b.box(x + 0.14, 1.42, z + 0.09, 0.07, 0.28, 0.07, fur);
      b.box(x, 1.33, z + 0.13, 0.2, 0.04, 0.02, { tint: YEL, emit: 0.8 });
    }
    // the sushi belt runs behind the screens, in at one end and out at the other
    const [B0, B1, BY, BZ] = BELT;
    b.box((B0 + B1) / 2, BY - 0.09, BZ, B1 - B0 + 0.3, 0.09, 0.34, { tint: '#3a3558', tex: 'grate' });
    b.box((B0 + B1) / 2, BY - 0.07, BZ + 0.18, B1 - B0 + 0.3, 0.05, 0.02, {
      tint: '#5ef0c8',
      emit: 1.4,
      group: G.SIGN2,
    });
    for (const x of [B0, -1.6, 0.9, B1]) b.box(x, 1.09, BZ, 0.08, BY - 1.18, 0.2, { tint: '#8d93ad' });
    for (const x of [B0 - 0.1, B1 + 0.1]) {
      b.box(x, 1.09, BZ, 0.44, BY - 0.72, 0.46, { tint: '#8a4b2c', tex: 'plank' });
      b.box(x, BY + 0.37, BZ, 0.5, 0.06, 0.52, { tint: '#d9304a' });
    }
    // the big bowl on the roof
    const [RX, RY, RZ] = RAMEN;
    const lacquer = { tint: '#e0263f', emit: 0.16, lit: true, solid: true, group: G.SIGN };
    const pale = (tint, emit = 0.1) => ({ tint, emit, lit: true, group: G.SIGN });
    b.box(RX, RY - 0.42, RZ, 0.9, 0.44, 0.7, { tint: '#3a3558', tex: 'panel' });
    for (const [k, y, h] of [
      [0.42, 0, 0.12],
      [0.58, 0.1, 0.18],
      [0.72, 0.26, 0.2],
      [0.82, 0.44, 0.2],
    ])
      b.cyl(RX, RY + y, RZ, k, h, 10, lacquer);
    b.cyl(RX, RY + 0.62, RZ, 0.84, 0.05, 10, { tint: '#ffe08a', emit: 0.4, lit: true, group: G.SIGN });
    b.cyl(RX, RY + 0.67, RZ, 0.75, 0.012, 10, { tint: '#e07a2a', emit: 0.22, lit: true, group: G.WARM });
    for (let i = 0; i < 12; i++)
      b.box(RX - 0.05 + (r() - 0.5) * 0.7, RY + 0.66, RZ + (r() - 0.5) * 0.7, 0.34, 0.06, 0.07, {
        ...pale('#ffd070', 0.12),
        rot: [0, r() * 3, 0],
      });
    for (const [x, a] of [
      [-0.42, 0.5],
      [-0.24, 0.85],
    ])
      b.box(RX + x, RY + 0.6, RZ - 0.36 + a * 0.05, 0.42, 0.62, 0.035, {
        tint: '#1f6a4a',
        tex: 'corr',
        rot: [-0.18, a, 0.06],
      });
    b.cyl(RX - 0.3, RY + 0.69, RZ + 0.32, 0.18, 0.06, 8, pale('#ffffff'));
    b.box(RX - 0.3, RY + 0.75, RZ + 0.32, 0.18, 0.012, 0.05, { tint: '#ff5a90', emit: 0.9 });
    b.box(RX - 0.24, RY + 0.75, RZ + 0.28, 0.05, 0.012, 0.14, { tint: '#ff5a90', emit: 0.9 });
    b.box(RX + 0.32, RY + 0.68, RZ + 0.4, 0.26, 0.1, 0.2, pale('#fff6e6'));
    b.box(RX + 0.32, RY + 0.78, RZ + 0.4, 0.13, 0.02, 0.1, { tint: '#ff9a1a', emit: 0.9 });
    for (let i = 0; i < 9; i++)
      b.box(RX + (r() - 0.5) * 1.0, RY + 0.72, RZ + (r() - 0.5) * 0.9, 0.06, 0.03, 0.06, {
        tint: '#5ef08a',
        emit: 0.4,
      });

    // ---- counter seats: the lantern, the counter edge and the floor cable show each seat's status
    const desks = STOOLS.map((x, i) => {
      if (x === null)
        return { x: SHRINE[0], z: SHRINE[1], ry: -Math.PI / 2, drone: [SHRINE[0] - 0.2, 2.9, SHRINE[1] + 0.2] };
      const own = { group: G.DESK + i };
      P.stool(b, x, 0.62, 0.6, i === 2 ? '#22a89c' : '#b3122f');
      P.terminal(kit, i, x, 1.09, -0.62, 0.22, 0.88, 0.54);
      b.box(x, 0.84, -0.485, 1.5, 0.06, 0.03, { tint: '#0d0a18', glow: '#ffffff', emit: 1.5, ...own });
      b.cyl(x, 3.08, -0.78, 0.22, 0.44, 8, {
        tint: '#2a2434',
        glow: '#ffffff',
        emit: 1.05,
        lit: true,
        cell: 9,
        ...own,
      });
      for (const y of [3.03, 3.51]) b.box(x, y, -0.78, 0.27, 0.06, 0.27, { tint: '#1a1626' });
      b.box(x, 3.57, -0.78, 0.03, 0.2, 0.03, { tint: '#1a1626' });
      return { x, z: 0.62, ry: Math.PI - 0.12, drone: [x, 2.7, 1.9] };
    });
    [
      [0.35, 0],
      [-1.35, 2],
      [2.05, 3],
      [-3.05, 4],
    ].forEach(([x, i]) => {
      const z = 1.45 + (2.05 - x) * 0.13;
      floorCable(b, i, [
        [3.3, z],
        [x, z],
        [x, 0.9],
      ]);
    });

    // ---- capsule rooms: one lit window for every job that is resting
    const room = [0, 1, 2, 3, 4];
    let k2 = 0;
    for (let k = 0; k < 3; k++) {
      const y = k * 2.35;
      const o = k === 1 ? 0.2 : 0;
      const face = -4.4 + o;
      b.box(-5.68 + o, y, 1.6, 2.56, 2.3, 5.0, { tint: ['#4a6a94', '#8a4a6a', '#5a5a94'][k], tex: 'panel' });
      b.box(-5.68 + o, y + 2.22, 1.6, 2.62, 0.12, 5.14, { tint: '#2b2547' });
      P.window(b, face, y + 0.75, 0.1, 1.2, 0.95, 'x', G.WIN + room[k2++], PALETTE[k], r);
      if (k)
        P.window(b, -5.7 + o, y + (k === 1 ? 1.1 : 0.75), 4.1, 1.5, 0.95, 'z', G.WIN + room[k2++], PALETTE[k + 2], r);
      b.box(face + 0.02, y + 0.05, 2.7, 0.08, 1.8, 0.95, { tint: '#23307a', tex: 'panel' });
      b.box(face + 0.1, y + 1.95, 2.7, 0.06, 0.08, 0.95, { tint: k === 1 ? MAG : CY, emit: 1.7, group: G.SIGN2 });
      if (k) {
        b.box(-3.9, y - 0.08, 2.1, 0.95, 0.1, 3.6, { tint: '#3a3558', tex: 'grate' });
        for (let i = 0; i <= 9; i++) b.box(-3.46, y, 0.36 + i * 0.387, 0.05, 0.6, 0.05, { tint: '#211d36' });
        b.box(-3.46, y + 0.6, 2.1, 0.07, 0.06, 3.6, { tint: '#aeb9d0' });
      }
    }
    for (let i = 7; i < 15; i++) b.box(-3.7, 0.2 + i * 0.32, 4.15, 0.05, 0.05, 0.46, { tint: '#c9a0b8' });
    for (const z of [3.92, 4.38]) b.box(-3.7, 2.2, z, 0.06, 2.8, 0.06, { tint: '#c9a0b8' }); // pulled up, like on any fire escape
    P.tank(b, -6.05, 7.5, 0.15, 0.75);
    for (const [i, j] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [-0.5, 0.5],
      [0.5, 0.5],
    ])
      b.box(-6.05 + i, 7.04, 0.15 + j, 0.12, 0.4, 0.12, { tint: '#8d93ad' });
    P.ac(b, -4.85, 7.16, -0.2, true);
    P.ac(b, -6.2, 7.16, 3.4, false);
    b.box(-5.1, 7.65, 2.5, 3.2, 1.95, 0.2, { tint: '#211d36', tex: 'panel', rot: [0, Math.PI / 4, 0] });
    for (const o of [-0.8, 0.8]) b.box(-5.1 + o * 0.7, 7.1, 2.5 - o * 0.7, 0.14, 0.6, 0.14, { tint: '#8d93ad' });
    const board = new Panel(92, 52, { power: 1.25 });
    const bp = board.plane(3.0, 1.7);
    bp.rotation.y = Math.PI / 4;
    bp.position.set(-5.02, 8.63, 2.58);
    root.add(bp);

    // ---- finished jobs wait on the bench
    P.vending(b, s, -6.42, 4.75, '#1f6f8f');
    P.vending(b, s, 4.1, -2.0, '#c0203f');
    b.box(-2.85, 0.47, 3.25, 0.6, 0.12, 3.15, { tint: '#d8935a', tex: 'plank' });
    for (const z of [1.85, 3.25, 4.65]) b.box(-2.85, 0, z, 0.46, 0.47, 0.12, { tint: '#8d93ad', tex: 'panel' });
    b.box(-2.54, 0.44, 3.25, 0.03, 0.05, 3.15, { tint: '#5ef08a', emit: 1.1 });

    // ---- shrine of servers, the fifth desk
    const red = { tint: '#e0263f', emit: 0.22, lit: true, solid: true };
    const own = { group: G.DESK + 1 };
    for (const z of [0.3, 3.3]) {
      b.box(5.1, 0, z, 0.26, 3.2, 0.26, red);
      b.box(5.1, 0, z, 0.42, 0.3, 0.42, { tint: '#1a1626' });
    }
    b.box(5.1, 3.2, 1.8, 0.36, 0.24, 4.4, red);
    b.box(5.1, 3.44, 1.8, 0.5, 0.12, 4.7, { tint: '#1a1626' });
    b.box(5.1, 2.6, 1.8, 0.2, 0.2, 3.4, red);
    b.box(5.3, 3.28, 1.8, 0.03, 0.07, 4.3, { tint: '#0d0a18', glow: '#ffffff', emit: 1.6, ...own });
    for (let i = 0; i < 4; i++) b.box(5.12, 2.32, 0.95 + i * 0.57, 0.03, 0.28, 0.16, { tint: '#f3efe6' });
    b.box(4.15, 0, 1.8, 1.7, 0.22, 2.9, { tint: '#8d87ad', tex: 'concrete' });
    const q = rng(5);
    for (const z of [0.95, 2.65]) P.rack(b, 4.0, z, q, { X: true, y: 0.22, h: 2.0 });
    b.box(4.2, 0.22, 1.8, 0.7, 0.72, 0.66, { tint: '#3a3558', tex: 'tech' });
    P.terminal(kit, 1, 4.45, 0.94, 1.8, Math.PI / 2, 0.62, 0.56);
    b.box(5.03, 0.02, 1.8, 0.04, 0.05, 2.6, { tint: '#0d0a18', glow: '#ffffff', emit: 1.2, ...own, ghost: true });
    floorCable(b, 1, [
      [5.0, 1.55],
      [5.7, 1.55],
    ]);
    floorCable(b, 1, [
      [5.0, 2.05],
      [5.7, 2.05],
    ]);
    P.crate(b, ...SHRINE, 0.72, '#5a2fd0');
    b.cable([4.0, 2.2, 0.95], [4.1, 4.9, -2.5], 0.5, { t: 0.08, tint: '#b3122f' });
    b.cable([4.0, 2.2, 2.6], [4.3, 4.9, -2.5], 0.8, { t: 0.07, tint: '#1f6f7a' });

    // ---- ways out: the gate to the street, under the line, and at the other end of the alley the stairs down to the bar
    for (const x of [GATE - 0.92, GATE + 0.92]) {
      b.box(x, 0, -4.5, 0.2, 2.72, 0.2, red);
      b.box(x, 0, -4.5, 0.34, 0.24, 0.34, { tint: '#1a1626' });
    }
    b.box(GATE, 2.72, -4.5, 2.34, 0.18, 0.28, red);
    b.box(GATE, 2.9, -4.5, 2.5, 0.09, 0.38, { tint: '#1a1626' });
    s.add(GATE, 1.36, -4.78, 1.68, 2.7, 36, 58, VIEW.street, { group: G.TOWN, power: 1.2 });
    f.box(GATE, -0.085, -2.65, 1.7, 0.1, 4.3, { tint: '#7d78a6', tex: 'paver', skip: TOP });
    b.box(GATE + 0.17, 3.02, -4.52, 1.9, 0.66, 0.12, { tint: '#1a1430' });
    s.add(
      GATE + 0.17,
      3.35,
      -4.45,
      1.84,
      0.58,
      58,
      18,
      (c, w, h) => {
        c.fillStyle = '#081018';
        c.fillRect(0, 0, w, h);
        ink.words(c, 'THE', w / 2, 1, 1, '#5ef0c8');
        ink.words(c, 'STEEP END', w / 2, 10, 1, '#ffb45e');
      },
      { group: G.SIGN2, power: 1.9 },
    );
    const [DX, DZ] = DOWN;
    const chrome = { tint: '#b9c4dc', tex: 'panel' };
    for (const o of [-0.74, 0.74]) {
      b.box(DX + o, 0, DZ + 0.12, 0.14, 2.3, 0.26, chrome);
      b.box(DX + o * 0.88, 0.05, DZ + 0.2, 0.04, 2.2, 0.04, { tint: o < 0 ? CY : MAG, emit: 1.5, group: G.SIGN });
    }
    s.add(DX, 1.16, DZ + 0.03, 1.36, 2.3, 32, 50, VIEW.stairs, { group: G.ON, power: 1.35 });
    b.box(DX, 0, DZ + 0.3, 1.36, 0.05, 0.3, { tint: '#ffcf3a', tex: 'hazard' });
    f.box(DX, -0.085, DZ + 0.75, 1.5, 0.1, 1.05, { tint: '#7d78a6', tex: 'paver', skip: TOP });
    b.box(DX, 2.3, DZ + 0.2, 1.72, 0.13, 0.44, { tint: '#3a3558', tex: 'panel' });
    b.box(DX + 0.87, 2.34, DZ + 0.2, 0.03, 0.06, 0.44, { tint: CY, emit: 1.5, group: G.SIGN2 });
    b.box(DX, 2.43, DZ + 0.16, 1.72, 0.84, 0.12, { tint: '#1a1430' });
    s.add(
      DX,
      2.85,
      DZ + 0.23,
      1.66,
      0.78,
      43,
      20,
      (c, w, h) => {
        c.fillStyle = '#12061c';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, CY);
        ink.words(c, 'CHROME', w / 2, 2, 1, '#ff5f90');
        ink.words(c, '& TONIC', w / 2, 11, 1, ['#ffb45e', CY]);
      },
      { group: G.SIGN, power: 1.9 },
    );
    {
      const [x, z] = [-3.8, 5.15];
      b.box(x, 0, z, 0.62, 0.1, 0.62, { tint: '#1a1626' });
      b.box(x, 0.1, z, 0.56, 0.76, 0.56, { tint: '#1a1430' });
      b.box(x, 0.86, z, 0.62, 0.06, 0.62, { tint: '#1a1626' });
      for (const X of [false, true])
        s.add(
          x + (X ? 0.29 : 0),
          0.48,
          z + (X ? 0 : 0.29),
          0.54,
          0.74,
          24,
          33,
          (c, w, h) => {
            c.fillStyle = '#12061c';
            c.fillRect(0, 0, w, h);
            ink.frame(c, w, h, MAG);
            ink.text(c, '酒', w / 2, h / 2 + 1, 19, '#ff8fb0', 700);
          },
          { ry: X ? Math.PI / 2 : 0, group: G.SIGN, power: 1.6 },
        );
    } // the lamp on the ground that bars put out

    for (const [x, y, z, w, i] of [
      [GATE, 2.77, -4.34, 2.0, 0],
      [DX, 2.33, DZ + 0.44, 1.72, 1],
    ])
      b.box(x, y, z, w, 0.08, 0.04, { tint: '#0d0a18', glow: '#ffffff', emit: 1.6, group: G.PLACE + i }); // how things stand behind each door

    // ---- signs
    const blade = (x, y, z, w, h, txt, col, group, sz) => {
      b.box(x, y, z, 0.2, h, w, { tint: '#1a1430', tex: 'panel' });
      s.add(
        x + 0.115,
        y + h / 2,
        z,
        w - 0.08,
        h - 0.08,
        Math.round(w * 20),
        Math.round(h * 20),
        (c, W, H) => {
          c.fillStyle = '#0b0614';
          c.fillRect(0, 0, W, H);
          ink.frame(c, W, H, col);
          ink.vertical(c, txt, W / 2, H / 2 - (txt.length - 1) * sz * 0.52, sz, sz * 1.04, col);
        },
        { ry: Math.PI / 2, group, power: 2 },
      );
    };
    blade(3.6, 7.9, -4.15, 1.3, 4.6, 'ラーメン', '#ff5a6a', G.SIGN, 21);
    blade(-0.2, 8.2, -4.3, 1.0, 2.5, '寿司', '#5ef0c8', G.SIGN2, 17);
    b.box(5.35, 10.8, -4.66, 3.2, 1.5, 0.3, { tint: '#1a1430', tex: 'panel' });
    s.add(
      5.35,
      11.55,
      -4.5,
      3.05,
      1.36,
      47,
      21,
      (c, w, h) => {
        c.fillStyle = '#0b0614';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, VIO);
        ink.words(c, "FIXER'S", w / 2, 3, 1, '#ff4a7d');
        ink.words(c, 'BOOTH', w / 2, 11, 1, CY);
      },
      { group: G.SIGN2, power: 2 },
    );
    // bell that rings when somebody needs you, hung from the line
    b.box(3.9, 4.55, -1.5, 0.06, 1.0, 0.06, { tint: '#8d93ad' });
    b.box(3.9, 3.4, -1.45, 1.25, 1.15, 0.16, { tint: '#1a1430' });
    s.add(
      3.9,
      3.98,
      -1.35,
      1.15,
      1.05,
      18,
      17,
      (c, w, h) => {
        c.fillStyle = YEL;
        c.fillRect(0, 0, w, h);
        ink.bits(
          c,
          [
            '....##....',
            '...####...',
            '..######..',
            '..######..',
            '..######..',
            '..######..',
            '.########.',
            '##########',
            '..........',
            '....##....',
          ],
          4,
          3,
          1,
          '#17110a',
        );
      },
      { group: G.ALERT, power: 1.3 },
    );

    // ---- clutter
    P.bulbs(b, [-4.3, 5.5, -1.58], [0.2, 5.5, -1.58], 0.2, 7);
    P.bulbs(b, [0.2, 5.5, -1.58], [6.8, 5.5, -1.58], 0.25, 9);
    b.cable([-4.35, 6.8, 0.4], [4.1, 5.5, -1.7], 0.6, { n: 10 });
    P.bike(b, 1.7, 4.4, 0.25, '#e0203a');
    P.bag(b, 6.5, 3.5, 0.5);
    b.box(4.71, 0, -2.9, 0.18, 5.0, 0.18, { tint: '#5c5480' });

    b.light(-2.6, 3.0, -1.5, AMB, 2.3, 6.5)
      .light(0.0, 3.0, -1.5, AMB, 2.4, 6.5)
      .light(2.4, 3.0, -1.5, AMB, 2.0, 6)
      .light(-0.6, 2.7, 1.5, '#ff8a5a', 3.4, 6.5)
      .light(2.2, 2.3, 1.4, '#ff5a4a', 2.2, 5);
    b.light(4.9, 9, -3.2, MAG, 7, 9)
      .light(0.9, 8.4, -3.4, '#5ef0c8', 3.4, 6)
      .light(5.9, 2.3, 1.8, MAG, 3.6, 6)
      .light(5.0, 1.6, 1.8, CY, 2.4, 4)
      .light(-6.5, 1.5, 5.8, CY, 2.6, 4.5)
      .light(-3.0, 4.2, 2.2, VIO, 4, 6)
      .light(-1.4, 3.2, 4.0, '#ffc070', 3.2, 6)
      .light(2.4, 2.6, 5.6, '#b9c4ff', 3.0, 5)
      .light(-5.0, 9.6, 1.6, CY, 3.2, 5);
    b.light(GATE, 1.8, -3.7, AMB, 4, 5.5)
      .light(DX, 1.4, DZ + 1.0, MAG, 3.2, 4.5)
      .light(4.1, 1.4, -1.0, '#c8dcff', 2.0, 3.5);
    b.light(12, 11, 0, BLU, 50, 24, { soft: 0.8 }).light(-3, 12, 13, '#c04aff', 50, 24, { soft: 0.8 });
    b.light(2.6, 3.8, 0.6, '#fff', 7, 10, { stat: true })
      .light(-3.9, 9, 3.9, '#fff', 5, 7, { stat: true })
      .light(-0.8, 2.6, -1.4, '#fff', 1.6, 5, { stat: true });

    return {
      view: { w: 19.4, h: 18.4, target: [0, 3.75, 0], focus: [0.4, 1.5, 0.8], yaw: 45, pitch: 29, yawRange: 40 },
      env: { wet: 0.55, gloss: 0, rain: 1, clip: 7.02 },
      desks,
      rest: BENCH.map((z) => ({ x: -2.8, z, ry: Math.PI / 2, drone: [-1.9, 2.7, z] })),
      hermes: { x: -1.1, z: -1.52, ry: 0.15, y: 0.17, job: 'ramen' },
      doors: [
        {
          to: 'street',
          label: 'To The Steep End',
          at: [GATE, 1.5, -4.5],
          box: [GATE - 1.05, 0, -4.8, GATE + 1.05, 3.7, -4.3],
        },
        {
          to: 'room',
          label: 'Down to Chrome & Tonic',
          at: [DX, 1.4, DZ],
          box: [DX - 0.85, 0, DZ, DX + 0.85, 3.3, DZ + 0.5],
        },
      ],
      /** The roof screen: what matters most right now, and who it is about. */
      board: {
        panel: board,
        draw(c, w, h, rows, mood) {
          const shown = STATUS_COLOR[mood] ? mood : 'idle';
          const col = STATUS_COLOR[shown];
          const n = rows.filter((j) => j.status === shown).length;
          c.fillStyle = '#070b16';
          c.fillRect(0, 0, w, h);
          ink.frame(c, w, h, col);
          c.fillStyle = col;
          c.fillRect(34, 5, 1, h - 10);
          ink.bits(c, STATUS_ICON[shown], 6, n ? 6 : 14, 3, col);
          if (n) {
            c.font = '800 15px ui-monospace, Menlo, Consolas, monospace';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(String(n), 17, 42);
          }
          if (rows.length) names(c, rows, 39, 6, 9, 5);
          else ink.text(c, '休憩中', 63, 26, 14, '#7d8cff', 800); // on a break
        },
      },
      /** A hologram tree with one bough of blossom per project, fuller with more jobs. */
      projects(list) {
        const v = [];
        const hr = rng(15);
        for (let i = 0; i < 26; i++) {
          const k = i / 26;
          v.push([Math.sin(k * 3) * 0.3, k * 1.7, 0, 0.13, '#b98aff']);
        }
        const spots = [
          [0.1, 2.15, 0.1],
          [-0.75, 1.6, 0.25],
          [0.85, 1.65, -0.2],
          [0.15, 1.6, 0.8],
          [-0.1, 1.7, -0.8],
          [0.05, 2.75, 0],
        ];
        list.forEach(([, n], i) => {
          const [x, y, z] = spots[i];
          const size = 0.42 + Math.min(9, n) * 0.035;
          for (let j = 0; j < 30 + Math.min(9, n) * 8; j++) {
            const a = hr() * 6.28;
            const u = hr() * 2 - 1;
            const k = size * Math.cbrt(hr());
            v.push([
              x + Math.cos(a) * Math.sqrt(1 - u * u) * k,
              y + u * k * 0.6,
              z + Math.sin(a) * Math.sqrt(1 - u * u) * k,
              0.09 + hr() * 0.08,
              PALETTE[(i + 2) % 6],
            ]);
          }
        });
        const tree = hologram(v, { power: 0.2, group: G.SCREEN });
        tree.position.set(5.5, 0.1, 4.85);
        tree.scale.setScalar(1.1);
        return tree;
      },
      finish() {
        root.add(
          rain(300, [14, 15, 12], 4),
          steam([
            [2.8, 0, 5.6, '#8f7bff', 2.6],
            [-0.9, 0, 5.6, '#6fa8ff', 1.9],
            [POT[0], 1.5, POT[1], '#7a5a40', 0.7],
            [RAMEN[0] + 0.3, RAMEN[1] + 0.75, RAMEN[2], '#d0a884', 1.9],
            [RAMEN[0] - 0.5, RAMEN[1] + 0.75, RAMEN[2], '#b08a68', 1.5],
          ]),
        );
        // The train runs while there is work under way, and finishes its last trip when there isn't.
        const tb = new Builder({ cell: 1 });
        for (let c = 0; c < 3; c++) {
          const x = (c - 1) * 5.3;
          tb.box(x, 0.25, 0, 5.1, 1.75, 1.9, { tint: '#aeb9d0', tex: 'panel', ghost: true });
          tb.box(x, 2.0, 0, 4.9, 0.14, 1.6, { tint: '#5a5478', ghost: true });
          tb.box(x, 0.55, 0.96, 5.1, 0.12, 0.02, { tint: MAG, emit: 1.4 });
          for (let i = 0; i < 5; i++)
            tb.box(x - 1.9 + i * 0.95, 0.95, 0.96, 0.66, 0.62, 0.03, { tint: '#ffcf8a', emit: 0.75 });
        }
        const train = new THREE.Group();
        train.position.set(0, 5.95, -3.2);
        train.updateMatrixWorld(true);
        train.add(tb.mesh(materials().base, { ...world, matrix: train.matrixWorld }));
        root.add(train);
        // Sushi goes round while there is work under way.
        const [from, to, high, deep] = BELT;
        const N = 13;
        const gap = (to - from) / N;
        const sb = new Builder({ cell: 1 });
        const ends = [];
        for (let i = 0; i < N; i++) {
          const x = from + i * gap;
          const at = (o, y, w, h, d, q) => sb.box(x + o, high + y, deep, w, h, d, { ghost: true, ...q });
          const rice = { tint: '#fffaf0', emit: 0.12, lit: true };
          const bright = (tint, emit = 0.3) => ({ tint, emit, lit: true });
          at(0, 0, 0.32, 0.03, 0.26, bright(['#d9304a', '#2f7fd0', '#e0c25a', '#5ef0c8'][i % 4], 0.35));
          at(gap / 2, 0, 0.03, 0.012, 0.3, { tint: '#8d93ad' });
          [
            () => {
              at(0, 0.03, 0.24, 0.08, 0.13, rice);
              at(0, 0.11, 0.28, 0.05, 0.15, bright('#ff7a3a'));
              at(0.02, 0.161, 0.04, 0.004, 0.15, bright('#ffd0b0'));
            },
            () => {
              for (const o of [-0.075, 0.075]) {
                at(o, 0.03, 0.13, 0.13, 0.14, { tint: '#1a4a38' });
                at(o, 0.16, 0.1, 0.012, 0.11, rice);
                at(o, 0.17, 0.045, 0.012, 0.045, bright('#ff5a4a', 0.6));
              }
            },
            () => {
              at(0, 0.03, 0.24, 0.08, 0.13, rice);
              at(0, 0.11, 0.27, 0.06, 0.15, bright('#ffd84a'));
              at(0, 0.03, 0.05, 0.142, 0.155, { tint: '#1a4a38' });
            },
            () => {
              at(0, 0.03, 0.24, 0.08, 0.13, rice);
              at(0, 0.11, 0.28, 0.05, 0.15, bright('#e02a4a'));
            },
            () => {
              at(0, 0.03, 0.2, 0.13, 0.17, { tint: '#1a4a38' });
              at(0, 0.16, 0.17, 0.04, 0.14, bright('#ff6a1a', 0.8));
            },
          ][(i * 3) % 5]();
          ends.push(sb.p.length / 3);
        }
        const belt = sb.mesh(materials().base, world);
        root.add(belt);
        const spots = belt.geometry.attributes.position;
        const start = spots.array.slice();
        let gone = 0;
        const serve = () => {
          let n = 0;
          ends.forEach((end, i) => {
            const o = ((i * gap + gone) % (to - from)) - i * gap;
            for (; n < end; n++) spots.array[n * 3] = start[n * 3] + o;
          });
          spots.needsUpdate = true;
        };
        // Chopsticks lift noodles out of the big bowl.
        const nb = new Builder({ cell: 0.5 });
        for (const o of [0, 0.1])
          nb.beam([-0.22, 0.42 - o * 0.6, o - 0.05], [1.35, 1.5 + o, 0.02 + o * 2.2], 0.07, {
            tint: '#ff4a5a',
            emit: 0.35,
            lit: true,
          });
        for (let i = 0; i < 8; i++)
          nb.box(
            -0.16 + (i % 4) * 0.075,
            -0.42 + (i % 3) * 0.03,
            -0.07 + (i >> 2) * 0.12,
            0.045,
            0.92 + (i % 2) * 0.05,
            0.045,
            { tint: '#ffd070', emit: 0.2, lit: true },
          );
        const bite = new THREE.Group();
        const [bx, by, bz] = RAMEN;
        bite.position.set(bx, by + 0.7, bz + 0.05);
        bite.updateMatrixWorld(true);
        bite.add(nb.mesh(materials().base, { ...world, matrix: bite.matrixWorld }));
        root.add(bite);
        let bites = 0;
        let tx = 99;
        let before = 0;
        let resting = 0;
        const lit = Array(5).fill(0);
        const order = [3, 1, 4, 2, 0];
        return {
          jobs(list) {
            resting = list.filter((j) => j.status === 'idle').length;
          },
          tick(t, dt, { busy }) {
            const step = Math.max(0, Math.min(0.2, t - before));
            before = t;
            if (tx < 40) tx += step * 7;
            else if (busy) tx = -16;
            train.position.x = tx;
            train.visible = Math.abs(tx) < 15.5;
            if (busy) {
              gone += step * 0.35;
              serve();
            }
            if (busy || bites % 1 > 0.02) bites += step * 0.22;
            const up = Math.min(1, Math.sin((bites % 1) * Math.PI) * 1.4);
            bite.position.y = by + 0.7 + up * 0.42;
            bite.rotation.z = up * 0.05 + Math.sin(t * 6) * 0.015 * up;
            const k = 1 - Math.exp(-dt * 3);
            order.forEach((w, i) => {
              lit[w] += ((i < resting ? 1 : 0.06) - lit[w]) * k;
              U.uG.value[G.WIN + w] = lit[w];
            });
          },
        };
      },
    };
  },
};
