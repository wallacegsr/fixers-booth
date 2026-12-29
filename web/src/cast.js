// The people and machines. Boxes only, a handful of moving parts each.
import * as THREE from 'three';
import { Builder, G, ICON, ink } from './kit.js';
import { Panel, materials } from './engine.js';

export const STATUS_COLOR = {
  idle: '#7d8cff',
  working: '#22f0e0',
  needs: '#ffe11a',
  paused: '#9fc4ff',
  error: '#ff2f4a',
  done: '#5ef08a',
};
export const STATUS_ICON = {
  idle: ICON.rest,
  working: ICON.code,
  needs: ICON.bang,
  paused: ICON.pause,
  error: ICON.cross,
  done: ICON.check,
};

const part = (fn) => {
  const b = new Builder({ cell: 0.3, uvScale: 1.1 });
  fn(b);
  return b;
};

function assemble(defs, root, world) {
  root.updateMatrixWorld(true);
  const { base } = materials();
  const out = {};
  for (const [name, pivot, b] of defs) {
    const g = new THREE.Group();
    g.position.set(...pivot);
    root.add(g);
    g.updateMatrixWorld(true);
    g.add(b.mesh(base, { ...world, matrix: g.matrixWorld }));
    out[name] = g;
  }
  return out;
}

class Actor {
  constructor(id, x, y, z, ry, iconY) {
    this.id = id;
    this.root = new THREE.Group();
    this.root.position.set(x, y, z);
    this.root.rotation.y = ry;
    this.icon = new Panel(14, 14, { power: 1.7 });
    this.bubble = this.icon.plane(0.62, 0.62);
    this.iconY = iconY;
    this.seed = x * 3.1 + z * 1.7;
    this.bubble.position.set(x, y + iconY, z);
    this.hit = new THREE.Box3(
      new THREE.Vector3(x - 0.55, y, z - 0.55),
      new THREE.Vector3(x + 0.55, y + iconY + 0.35, z + 0.55),
    );
    this.state = '';
  }
  setState(s) {
    if (s === this.state) return;
    this.state = s;
    const col = STATUS_COLOR[s];
    this.icon.draw((c, w, h) => {
      c.fillStyle = '#0a0716';
      c.fillRect(1, 0, w - 2, h - 2);
      c.fillRect(0, 1, w, h - 4);
      c.fillRect(6, h - 2, 2, 2);
      c.fillStyle = col;
      c.fillRect(1, 0, w - 2, 1);
      c.fillRect(1, h - 3, w - 2, 1);
      c.fillRect(0, 1, 1, h - 4);
      c.fillRect(w - 1, 1, 1, h - 4);
      const ic = STATUS_ICON[s];
      ink.bits(c, ic, 3, 2, 1, col);
    });
    this.onState?.(s);
  }
  face(q, t) {
    this.bubble.quaternion.copy(q);
    this.bubble.position.y = this.root.position.y + this.iconY + Math.sin(t * 1.6 + this.seed) * 0.05;
    const k = this.state === 'needs' ? 1.12 + 0.12 * Math.sin(t * 5) : 1;
    this.bubble.scale.setScalar(k);
  }
}

// Seated netrunner. look: jacket, trim, skin, hair colours and a head style.
export function runner(id, x, z, ry, look, world, { seat = 0, reach = 1.05 } = {}) {
  const a = new Actor(id, x, seat, z, ry, 2.12);
  const { jacket, trim, skin, hair, style, pants = '#2a2540' } = look;
  const legs = part((b) => {
    for (const s of [-1, 1]) {
      b.box(s * 0.14, 0.6, 0.2, 0.21, 0.19, 0.52, { tint: pants, tex: 'plain', bottom: true });
      b.box(s * 0.14, 0.14, 0.4, 0.18, 0.5, 0.18, { tint: pants, tex: 'plain' });
      b.box(s * 0.14, 0.04, 0.46, 0.21, 0.13, 0.32, { tint: '#e8e4ff', tex: 'plain' });
      b.box(s * 0.14, 0.04, 0.625, 0.2, 0.05, 0.02, { tint: trim, emit: 0.8 });
    }
  });
  const torso = part((b) => {
    b.box(0, 0, 0, 0.6, 0.6, 0.36, { tint: jacket, tex: 'panel', bottom: true });
    b.box(0, 0, 0, 0.62, 0.09, 0.38, { tint: '#15121f' });
    b.box(0, 0.54, -0.06, 0.5, 0.17, 0.34, { tint: jacket, tex: 'plain' });
    b.box(0, 0.69, -0.06, 0.5, 0.03, 0.34, { tint: trim, emit: 1.1 });
    b.box(0.0, 0.1, 0.185, 0.05, 0.42, 0.012, { tint: trim, emit: 0.9 });
    // back patch
    b.box(0, 0.36, -0.186, 0.34, 0.05, 0.012, { tint: trim, emit: 1.3 });
    b.box(-0.1, 0.18, -0.186, 0.05, 0.2, 0.012, { tint: trim, emit: 1.3 });
    b.box(0.1, 0.18, -0.186, 0.05, 0.2, 0.012, { tint: trim, emit: 1.3 });
    b.box(0, 0.12, -0.186, 0.16, 0.05, 0.012, { tint: trim, emit: 1.3 });
  });
  const head = part((b) => {
    b.box(0, 0, 0, 0.44, 0.4, 0.4, { tint: skin, tex: 'plain', bottom: true });
    if (style === 'hood') {
      b.box(0, -0.02, -0.07, 0.54, 0.52, 0.42, { tint: jacket, tex: 'plain', bottom: true });
      b.box(0, 0.42, 0.06, 0.54, 0.08, 0.36, { tint: jacket });
      for (const s of [-1, 1]) {
        b.box(s * 0.17, 0.5, -0.02, 0.14, 0.17, 0.12, { tint: jacket });
        b.box(s * 0.17, 0.52, 0.045, 0.07, 0.09, 0.012, { tint: trim, emit: 1.2 });
      }
    } else if (style === 'mohawk') {
      b.box(0, 0.4, -0.02, 0.45, 0.04, 0.41, { tint: '#241a33' });
      for (let i = 0; i < 5; i++)
        b.box(0, 0.42, 0.16 - i * 0.09, 0.1, 0.24 - Math.abs(i - 1.6) * 0.04, 0.085, {
          tint: hair,
          emit: 0.55,
          lit: true,
        });
      for (const s of [-1, 1]) b.box(s * 0.23, 0.08, -0.02, 0.05, 0.16, 0.16, { tint: '#b9c4d8', tex: 'panel' });
    } else {
      b.box(0, 0.36, -0.02, 0.5, 0.12, 0.46, { tint: hair });
      b.box(0, 0.02, -0.18, 0.5, 0.4, 0.12, { tint: hair, bottom: true });
      for (const s of [-1, 1]) b.box(s * 0.23, 0.14, -0.04, 0.06, 0.28, 0.32, { tint: hair });
    }
    b.box(0, 0.17, 0.205, 0.46, 0.1, 0.04, { tint: trim, emit: 1.8 });
    b.box(0, 0.15, 0.2, 0.48, 0.14, 0.03, { tint: '#15121f' });
  });
  const arm = () =>
    part((b) => {
      b.box(0, -0.3, 0, 0.18, 0.36, 0.19, { tint: jacket, tex: 'plain', bottom: true });
      b.box(0, -0.52, 0, 0.14, 0.24, 0.15, { tint: '#aab6cc', tex: 'panel', bottom: true });
      b.box(0, -0.31, 0, 0.19, 0.03, 0.2, { tint: trim, emit: 0.9 });
    });
  const p = assemble(
    [
      ['legs', [0, 0, 0], legs],
      ['torso', [0, 0.72, 0], torso],
      ['head', [0, 1.42, 0], head],
      ['armL', [-0.39, 1.26, 0], arm()],
      ['armR', [0.39, 1.26, 0], arm()],
    ],
    a.root,
    world,
  );
  p.armL.rotation.x = p.armR.rotation.x = -reach;
  const pose = { lean: 0, head: 0, L: -reach, R: -reach, Lz: 0, Rz: 0, y: 0 };
  a.tick = (t, dt, s, me) => {
    const u = t + a.seed;
    const want = { lean: 0.04, head: 0.16, L: -reach, R: -reach, Lz: 0.12, Rz: -0.12, y: 0 };
    if (s === 'idle')
      Object.assign(want, { lean: 0.07, head: 0.5 + Math.sin(u * 0.55) * 0.09, L: -0.5, R: -0.5 }); // nodding off
    else if (s === 'done')
      Object.assign(want, { lean: -0.12, head: 0.3 + Math.sin(u * 0.8) * 0.04, L: -0.45, R: -0.45 });
    else if (s === 'working')
      Object.assign(want, {
        lean: 0.09,
        head: 0.14 + Math.sin(u * 0.9) * 0.05,
        L: -reach + Math.sin(u * 15) * 0.09,
        R: -reach + Math.sin(u * 13 + 2) * 0.09,
      });
    else if (s === 'needs') {
      if (me) Object.assign(want, { lean: -0.05, head: -0.12, R: -2.85, Rz: -0.18 + Math.sin(u * 6) * 0.25 });
      else Object.assign(want, { L: -reach + Math.sin(u * 14) * 0.08, R: -reach + Math.sin(u * 12) * 0.08 });
    } else if (s === 'error')
      Object.assign(
        want,
        me
          ? { lean: 0.2, head: 0.42, L: -2.35, R: -2.35, Lz: -0.35, Rz: 0.35, y: Math.sin(u * 2) * 0.12 }
          : { head: 0.05 },
      );
    const k = 1 - Math.exp(-dt * 12);
    for (const q in want) pose[q] += (want[q] - pose[q]) * k;
    p.torso.rotation.x = pose.lean;
    p.head.rotation.set(pose.head, pose.y, 0);
    p.head.position.z = pose.lean * 0.6;
    p.armL.rotation.set(pose.L, 0, pose.Lz);
    p.armR.rotation.set(pose.R, 0, pose.Rz);
    p.torso.scale.y = 1 + Math.sin(u * 1.7) * 0.012;
  };
  return a;
}

// What Hermes wears and holds in each place. The right hand works, the left one holds what it goes into.
const JOBS = {
  tea: {
    // pours tea from high up
    coat: '#1f7a62',
    stream: '#ffb14a',
    wear: (b) => {
      b.box(0, -0.62, 0.225, 0.56, 1.16, 0.05, { tint: '#f0e4cc' });
      b.box(0, 0.02, 0.245, 0.58, 0.05, 0.03, { tint: '#8a4b2c' });
      b.box(0, -0.34, 0.262, 0.3, 0.2, 0.02, { tint: '#d8c7a4' });
      for (const s of [-1, 1]) b.box(s * 0.17, 0.5, 0.24, 0.06, 0.28, 0.03, { tint: '#8a4b2c' });
    },
    right: (b) => {
      const t = { tint: '#e8f0ee', bottom: true };
      b.box(-0.02, -0.17, 0, 0.32, 0.26, 0.28, t);
      b.box(-0.02, 0.09, 0, 0.22, 0.05, 0.2, { tint: '#1f7a62' });
      b.box(-0.02, 0.14, 0, 0.06, 0.05, 0.06, { tint: '#ffcf3a' });
      b.box(-0.23, -0.08, 0, 0.14, 0.09, 0.09, t);
      b.box(-0.31, 0.0, 0, 0.08, 0.09, 0.08, t);
      b.box(-0.02, -0.06, 0.143, 0.3, 0.05, 0.01, { tint: '#22f0e0', emit: 0.8 });
    },
    left: (b) => {
      b.box(0.02, -0.05, 0, 0.24, 0.16, 0.24, { tint: '#f3efe6', bottom: true });
      b.box(0.02, 0.11, 0, 0.18, 0.012, 0.18, { tint: '#c8742a', emit: 0.5 });
      b.box(0.02, 0.06, 0, 0.25, 0.025, 0.25, { tint: '#22f0e0', emit: 0.7 });
    },
  },
  bar: {
    // shakes, then pours
    coat: '#b3122f',
    stream: '#ff5aa0',
    wear: (b) => {
      b.box(0, 0.0, 0.238, 0.36, 0.76, 0.02, { tint: '#f3efe6' });
      for (const s of [-1, 1]) {
        b.box(s * 0.09, 0.66, 0.27, 0.13, 0.12, 0.05, { tint: '#15121f' });
        b.box(s * 0.2, 0.0, 0.25, 0.1, 0.74, 0.03, { tint: '#15121f' });
      }
      b.box(0, 0.68, 0.285, 0.06, 0.08, 0.05, { tint: '#ff2a66', emit: 1.2 });
      for (let i = 0; i < 3; i++) b.box(0, 0.12 + i * 0.16, 0.252, 0.04, 0.04, 0.02, { tint: '#ffcf3a', emit: 0.6 });
    },
    right: (b) => {
      const t = { tint: '#dfe8f8', tex: 'panel', bottom: true };
      b.box(0, -0.24, 0, 0.21, 0.32, 0.21, t);
      b.box(0, 0.08, 0, 0.17, 0.1, 0.17, t);
      b.box(0, 0.18, 0, 0.1, 0.08, 0.1, t);
      b.box(0, 0.05, 0, 0.225, 0.025, 0.225, { tint: '#22f0e0', emit: 1 });
    },
    left: (b) => {
      const s = { tint: '#c9d4ea', bottom: true };
      b.box(0.02, -0.16, 0, 0.17, 0.02, 0.17, s);
      b.box(0.02, -0.14, 0, 0.04, 0.14, 0.04, s);
      b.box(0.02, 0.0, 0, 0.12, 0.06, 0.12, { tint: '#ff5aa0', emit: 0.8, bottom: true });
      b.box(0.02, 0.06, 0, 0.21, 0.06, 0.21, { tint: '#ff5aa0', emit: 0.8, bottom: true });
      b.box(0.02, 0.12, 0, 0.28, 0.03, 0.28, s);
    },
  },
  ramen: {
    // dips the noodles, lifts them and shakes off the water
    coat: '#2a4fa8',
    wear: (b) => {
      b.box(0, 0.0, 0.238, 0.3, 0.76, 0.02, { tint: '#f3efe6' });
      for (const s of [-1, 1]) b.box(s * 0.17, 0.0, 0.25, 0.08, 0.76, 0.03, { tint: '#e8f0ff' });
      b.box(0, -0.12, 0, 0.84, 0.13, 0.5, { tint: '#d9304a', bottom: true });
      b.box(0, -0.62, 0.22, 0.6, 0.52, 0.05, { tint: '#22315e' });
    },
    hat: (b) => {
      b.box(0, 0.4, 0, 0.67, 0.1, 0.51, { tint: '#f3efe6', bottom: true });
      b.box(0, 0.4, 0.258, 0.12, 0.1, 0.012, { tint: '#ff2a4a', emit: 1 });
      b.box(0.36, 0.43, 0.02, 0.1, 0.16, 0.1, { tint: '#f3efe6', rot: [0, 0, 0.5] });
      b.box(0.4, 0.3, -0.06, 0.06, 0.18, 0.08, { tint: '#f3efe6', rot: [0, 0, 0.3] });
    },
    right: (b) => {
      b.box(0, -0.03, 0.18, 0.05, 0.05, 0.5, { tint: '#8a4b2c', bottom: true });
      const t = { tint: '#aeb9d0', tex: 'grate', bottom: true };
      b.box(0, -0.3, 0.46, 0.26, 0.28, 0.26, t);
      b.box(0, -0.02, 0.46, 0.29, 0.03, 0.29, { tint: '#dfe8f8', bottom: true });
      for (const [x, z, h] of [
        [-0.06, 0.4, 0.09],
        [0.06, 0.44, 0.12],
        [-0.02, 0.52, 0.1],
        [0.07, 0.54, 0.07],
      ])
        b.box(x, -0.01, z, 0.08, h, 0.08, { tint: '#ffe08a', emit: 0.35, lit: true });
      for (const [x, l] of [
        [-0.09, 0.16],
        [0.02, 0.22],
        [0.1, 0.13],
      ])
        b.box(x, -0.3 - l, 0.5, 0.03, l, 0.03, { tint: '#ffe08a', emit: 0.35, lit: true, bottom: true });
    },
    left: (b) => {
      b.box(0.02, -0.1, 0.04, 0.2, 0.07, 0.2, { tint: '#d9304a', bottom: true });
      b.box(0.02, -0.03, 0.04, 0.32, 0.12, 0.32, { tint: '#d9304a', bottom: true });
      b.box(0.02, 0.09, 0.04, 0.27, 0.012, 0.27, { tint: '#ffb45e', emit: 0.5 });
    },
  },
};

/** Hermes, who runs all three places. The screen face shows how it stands. */
export function fixer({ x, z, ry, y = 0, job }, world) {
  const a = new Actor('fixer', x, y, z, ry, 2.52);
  const { coat, wear, hat, right, left, stream } = JOBS[job];
  const gold = '#ffcf3a';
  const steel = '#aeb9d0';
  const torso = part((b) => {
    b.box(0, -0.75, 0, 0.66, 0.78, 0.4, { tint: '#1b1730', tex: 'panel' });
    b.box(0, 0, 0, 0.8, 0.78, 0.46, { tint: coat, tex: 'panel', bottom: true });
    wear(b);
    for (const s of [-1, 1]) {
      b.box(s * 0.31, 0.7, -0.04, 0.2, 0.3, 0.44, { tint: coat });
      b.box(s * 0.31, 0.99, -0.04, 0.2, 0.03, 0.44, { tint: gold, emit: 0.7 });
      b.box(s * 0.44, 0.6, 0, 0.16, 0.2, 0.4, { tint: gold, tex: 'hazard' });
    }
    b.box(0, 0.76, 0, 0.22, 0.2, 0.22, { tint: '#2a2540', tex: 'grate' });
  });
  const head = part((b) => {
    b.box(0, 0, 0, 0.62, 0.52, 0.46, { tint: steel, tex: 'panel', bottom: true });
    b.box(0, 0.05, 0.235, 0.54, 0.42, 0.02, { tint: '#07060f' });
    for (const s of [-1, 1]) {
      b.box(s * 0.34, 0.14, 0, 0.08, 0.24, 0.24, { tint: '#3a3354' });
      b.box(s * 0.385, 0.2, 0, 0.01, 0.12, 0.12, { tint: '#ff2a66', emit: 1.5 });
    }
    b.box(0.2, 0.52, -0.08, 0.03, 0.34, 0.03, { tint: '#3a3354' });
    b.box(0.2, 0.86, -0.08, 0.08, 0.08, 0.08, { tint: '#ff2a66', emit: 2, group: G.BLINK });
    hat?.(b);
  });
  const arm = () =>
    part((b) => {
      b.box(0, -0.34, 0, 0.22, 0.4, 0.24, { tint: coat, bottom: true });
      b.box(0, -0.62, 0, 0.17, 0.3, 0.18, { tint: steel, tex: 'panel', bottom: true });
    });
  const p = assemble(
    [
      ['torso', [0, 0.78, 0], torso],
      ['head', [0, 1.76, 0], head],
      ['armL', [-0.52, 1.46, 0], arm()],
      ['armR', [0.52, 1.46, 0], arm()],
    ],
    a.root,
    world,
  );
  const REACH = 0.72;
  const held = {
    ...assemble([['R', [0, -REACH, 0], part(right)]], p.armR, world),
    ...assemble([['L', [0, -REACH, 0], part(left)]], p.armL, world),
  };
  const flow = stream
    ? assemble(
        [['flow', [0, 0, 0], part((b) => b.box(0, 0, 0, 0.045, 1, 0.045, { tint: stream, emit: 1.1, bottom: true }))]],
        a.root,
        world,
      ).flow
    : null;
  if (flow) flow.visible = false;
  const face = new Panel(20, 15, { power: 1.6 });
  const fp = face.plane(0.5, 0.375);
  fp.position.set(0, 0.26, 0.252);
  p.head.add(fp);
  const tipped = new THREE.Euler();
  const level = new THREE.Quaternion();
  let mood = '';
  let blink = false;
  const draw = (s, shut) =>
    face.draw((c, w, h) => {
      const col = STATUS_COLOR[s];
      c.fillStyle = '#05060c';
      c.fillRect(0, 0, w, h);
      c.fillStyle = col;
      const eye = (x2) => {
        if (s === 'error') ink.bits(c, ['#..#', '.##.', '.##.', '#..#'], x2, 4, 1, col);
        else if (s === 'idle' || s === 'done' || shut) c.fillRect(x2, 7, 4, 1);
        else if (s === 'paused') {
          c.fillRect(x2, 4, 1, 5);
          c.fillRect(x2 + 3, 4, 1, 5);
        } else if (s === 'needs') {
          c.fillRect(x2, 3, 4, 6);
          c.fillStyle = '#05060c';
          c.fillRect(x2 + 1, 5, 2, 2);
          c.fillStyle = col;
        } else c.fillRect(x2, 4, 4, 5);
      };
      eye(3);
      eye(13);
      if (s === 'needs') c.fillRect(8, 10, 4, 3);
      else if (s === 'error') c.fillRect(6, 12, 8, 1);
      else if (s === 'working') {
        c.fillRect(6, 11, 1, 1);
        c.fillRect(7, 12, 6, 1);
        c.fillRect(13, 11, 1, 1);
      } else c.fillRect(7, 11, 6, 1);
    });
  a.onState = (s) => {
    mood = s;
    draw(s, false);
  };
  const pose = { L: -0.7, R: -0.9, Lz: 0.1, Rz: -0.1, tip: 0, head: 0, y: 0 };
  a.tick = (t, dt, s) => {
    const shut = s === 'working' && t % 3.7 < 0.14;
    if (shut !== blink) {
      blink = shut;
      draw(mood, shut);
    }
    const want = { L: -0.95, R: -1.0, Lz: 0.12, Rz: -0.12, tip: 0, head: 0.05, y: 0 };
    let pour = 0;
    let hurry = 9;
    if (s === 'working') {
      if (job === 'tea') {
        const q = (t * 0.2) % 1;
        pour = q > 0.22 && q < 0.8 ? 1 : 0;
        const up = pour ? Math.sin(((q - 0.22) / 0.58) * Math.PI) : 0;
        Object.assign(want, {
          L: -1.25,
          Lz: 0.5,
          R: -1.7 - up * 0.72,
          Rz: -0.55,
          tip: pour ? 0.75 : 0,
          head: pour ? 0.2 : 0.05,
          y: pour ? -0.1 : Math.sin(t * 0.7) * 0.3,
        });
      } else if (job === 'bar') {
        const q = (t * 0.2) % 1;
        pour = q > 0.68 && q < 0.94 ? 1 : 0;
        Object.assign(
          want,
          pour
            ? { L: -1.15, Lz: 0.5, R: -1.75, Rz: -0.65, tip: 2.1, head: 0.2, y: -0.1 }
            : q > 0.6
              ? {}
              : {
                  L: -1.0,
                  R: -2.05 + Math.sin(t * 17) * 0.3,
                  Rz: -0.1,
                  tip: 0.5 + Math.sin(t * 17 + 1) * 0.35,
                  y: Math.sin(t * 1.4) * 0.3,
                },
        );
        if (!pour) hurry = 26;
      } else {
        const q = (t * 0.3) % 1;
        const up = q > 0.45 && q < 0.92;
        const jolt = q > 0.56 && q < 0.8 ? Math.sin(t * 15) * 0.17 : 0;
        Object.assign(want, {
          L: -1.15,
          Lz: 0.2,
          R: (up ? -2.72 : -1.52) + jolt,
          Rz: -0.06,
          head: up ? -0.06 : 0.16,
          y: up ? 0.12 : 0.2,
        });
        hurry = 18;
      }
    }
    if (s === 'idle')
      Object.assign(want, { L: -1.0 + Math.sin(t * 1.4) * 0.08, R: -1.05, y: Math.sin(t * 0.3) * 0.2, head: 0.12 });
    if (s === 'needs') Object.assign(want, { L: -2.7, R: -0.8, y: 0, head: -0.08 });
    if (s === 'error') Object.assign(want, { L: -0.2, R: -0.2, y: Math.sin(t * 3) * 0.25 });
    const k = 1 - Math.exp(-dt * hurry);
    const slow = 1 - Math.exp(-dt * 9);
    for (const q in want) pose[q] += (want[q] - pose[q]) * (q === 'head' || q === 'y' ? slow : k);
    p.armL.rotation.set(pose.L, 0, pose.Lz);
    p.armR.rotation.set(pose.R, 0, pose.Rz);
    p.head.rotation.set(pose.head, pose.y, 0);
    held.L.quaternion.copy(p.armL.quaternion).invert();
    held.R.quaternion.setFromEuler(tipped.set(0, 0, pose.tip)).premultiply(level.copy(p.armR.quaternion).invert()); // what is held stays level, unless it pours
    if (flow) {
      // from the spout down into the cup
      const hand = (side, rx, rz) => [
        side * 0.52 + REACH * Math.sin(rz),
        1.46 - REACH * Math.cos(rz) * Math.cos(rx),
        -REACH * Math.cos(rz) * Math.sin(rx),
      ];
      const cy = hand(-1, pose.L, pose.Lz)[1];
      const [hx, hy, hz] = hand(1, pose.R, pose.Rz);
      const [sx, sy] = job === 'tea' ? [-0.36, 0.05] : [0, 0.27];
      const c = Math.cos(pose.tip);
      const n = Math.sin(pose.tip);
      const top = hy + sx * n + sy * c;
      flow.visible = !!pour && pose.tip > want.tip * 0.85 && top > cy + 0.15;
      flow.position.set(hx + sx * c - sy * n, cy + 0.08, hz);
      flow.scale.y = Math.max(0.01, top - cy - 0.08);
    }
    p.head.position.y = 1.76 + Math.sin(t * 1.9) * 0.015;
  };
  return a;
}

// Subagent helper that orbits a runner.
export function drone(cx, cy, cz, world, orbit = 1.1) {
  const a = new Actor('drone', cx, cy, cz, 0, 0.62);
  a.hit.makeEmpty();
  a.bubble.visible = false;
  const body = part((b) => {
    b.box(0, -0.15, 0, 0.36, 0.3, 0.36, { tint: '#d8deee', tex: 'panel', bottom: true });
    b.box(0, -0.07, 0.185, 0.2, 0.14, 0.02, { tint: '#22f0e0', emit: 2.2 });
    for (const s of [-1, 1]) {
      b.box(s * 0.28, 0.04, 0, 0.2, 0.05, 0.1, { tint: '#3a3354', bottom: true });
      b.box(s * 0.4, 0.09, 0, 0.34, 0.02, 0.34, { tint: '#7f8cff', emit: 0.35, lit: true, bottom: true });
    }
    b.box(0, -0.38, 0.02, 0.26, 0.2, 0.05, { tint: '#ffcf3a', emit: 0.5, lit: true, bottom: true });
  });
  const p = assemble([['body', [0, 0, 0], body]], a.root, world);
  a.home = [cx, cy, cz];
  const pos = {};
  a.tick = (t, dt, s) => {
    const sp = s === 'working' ? 0.8 : 0.25;
    pos.a = (pos.a ?? 0.6) + dt * sp;
    a.root.position.set(
      a.home[0] + Math.cos(pos.a) * orbit,
      a.home[1] + Math.sin(t * 2.1) * 0.12,
      a.home[2] + Math.sin(pos.a) * orbit * 0.8,
    );
    a.root.rotation.y = -pos.a + Math.PI;
    p.body.rotation.z = Math.sin(t * 2.6) * 0.1;
  };
  return a;
}

export const LOOKS = [
  { jacket: '#5a2fd0', trim: '#22f0e0', skin: '#c98d6e', hair: '#22f0e0', style: 'hood' },
  { jacket: '#23263d', trim: '#ff2a66', skin: '#8d5a44', hair: '#ff3fa0', style: 'mohawk', pants: '#3b3350' },
  { jacket: '#0f6d6a', trim: '#ff9a3c', skin: '#e0ac8a', hair: '#f3efe6', style: 'bob' },
  { jacket: '#a83a1e', trim: '#7d8cff', skin: '#6f4535', hair: '#2f6bff', style: 'mohawk', pants: '#1f2a3d' },
  { jacket: '#d8deee', trim: '#ff2a66', skin: '#d9a184', hair: '#8a4dff', style: 'bob', pants: '#3a3354' },
  { jacket: '#7a1240', trim: '#5ef0c8', skin: '#a8704f', hair: '#5ef0c8', style: 'hood', pants: '#1b1730' },
];
