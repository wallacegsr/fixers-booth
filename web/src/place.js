// What every place has in common: people come and go, screens and lights follow their jobs.
// A place only says what it looks like and where the spots are.
import * as THREE from 'three';
import { Builder, DESKS, Grid, ICON, Signs, ink, lin, rng } from './kit.js';
import { Panel, U, materials, signMaterial } from './engine.js';
import { LOOKS, STATUS_COLOR, STATUS_ICON, drone, fixer, runner } from './cast.js';
import { CY, YEL } from './props.js';
import { PLACES } from './places.js';
import { ORDER, moveIn, seating } from './seats.js';

const OFF = [0.012, 0.014, 0.04];
const PANE = [22, 20];
const PLATE = [28, 38]; // pixels in one window, and in the sign of a place

/**
 * design(kit) builds the scenery and returns:
 *   view      camera, env: wet, gloss, rain, clip
 *   desks     DESKS spots for active jobs, rest: spots for finished and quiet ones; each { x, z, ry, seat, drone }
 *   hermes    { x, z, ry, y, job }, with a job from JOBS in cast.js
 *   windows   optional: one [x, y, z, w, h, ry, rx, place] per job that has a room, best spots first
 *   plates    optional: one [x, y, z, w, h, ry, rx, place] per place that has windows, for its sign
 *   doors     optional: ways to other places, { to, label, at, box }
 *   board     { panel, draw(c, w, h, rows, mood, jobs) }
 *   overview  optional: true when its windows, screen and hologram show every job, also those in other places
 *   projects  (list of [name, weight]) => a hologram or a group of them, or null when there are none
 *   finish    () => { jobs(list), tick(t, dt, { working, busy }) }, run once the lights are in place
 */
export function createPlace({ seed, skyPower, design }) {
  const root = new THREE.Group();
  const grid = new Grid();
  const b = new Builder({ grid });
  const f = new Builder({ cell: 0.42 });
  const s = new Signs();
  const world = { grid, lights: b.lights, sky: '#7f6cc4', ground: '#8f4a78', skyPower };
  const screens = Array.from({ length: DESKS + 1 }, () => ({ planes: [], panel: new Panel(36, 22) }));
  const spare = screens[DESKS]; // the last one belongs to nobody
  const d = design({ b, f, s, root, world, r: rng(seed), screen: (i, ...plane) => screens[i].planes.push(plane) });

  // ---- bake and assemble
  const m = materials();
  const floor = f.mesh(m.ground, world);
  root.userData.floor = floor;
  root.add(b.mesh(m.base, world), floor, s.mesh(signMaterial));
  const flat = (planes, panel, cols = 1, rows = 1) => {
    // flat pictures from one canvas; cols and rows when each shows its own part
    const p = [];
    const uv = [];
    const ix = [];
    const v = new THREE.Vector3();
    planes.forEach(([x, y, z, w, h, ry, rx], n) => {
      const e = new THREE.Euler(rx, ry, 0, 'YXZ');
      const o = p.length / 3;
      const cx = n % cols;
      const cy = rows - 1 - (Math.floor(n / cols) % rows);
      for (const [i, j] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        v.set((i * w) / 2, (j * h) / 2, 0).applyEuler(e);
        p.push(v.x + x, v.y + y, v.z + z);
        uv.push((cx + (i + 1) / 2) / cols, (cy + (j + 1) / 2) / rows);
      }
      ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    const mesh = new THREE.Mesh(g, panel.mat);
    mesh.frustumCulled = false;
    root.add(mesh);
  };
  for (const set of screens) if (set.planes.length) flat(set.planes, set.panel);
  const panes = (d.windows ?? []).map(([x, y, z, w, h, ry, , place]) => {
    const a = (Math.abs(Math.cos(ry)) * w) / 2 + 0.12;
    const c = (Math.abs(Math.sin(ry)) * w) / 2 + 0.12;
    return {
      job: null,
      place,
      actor: {
        state: 'idle',
        root: { position: new THREE.Vector3(x, y + h / 2, z) },
        iconY: -0.4,
        hit: new THREE.Box3(new THREE.Vector3(x - a, y - h / 2, z - c), new THREE.Vector3(x + a, y + h / 2, z + c)),
      },
    };
  });
  const glass = panes.length ? new Panel(PANE[0] * 4, PANE[1] * Math.ceil(panes.length / 4), { power: 1.7 }) : null;
  if (glass) flat(d.windows, glass, 4, Math.ceil(panes.length / 4));
  const plates = d.plates ? new Panel(PLATE[0] * d.plates.length, PLATE[1], { power: 0.95 }) : null;
  if (plates) flat(d.plates, plates, d.plates.length);
  const doors = (d.doors ?? []).map((way) => ({
    ...way,
    id: 'to:' + way.to,
    actor: { hit: new THREE.Box3(new THREE.Vector3(...way.box.slice(0, 3)), new THREE.Vector3(...way.box.slice(3))) },
  }));
  const hermes = fixer(d.hermes, world);
  hermes.setState('idle');
  root.add(hermes.root, hermes.bubble);
  const extra = d.finish?.() ?? {};

  // ------------------------------------------------------------ live state
  const cast = new Map();
  const placed = new Map();
  const helpers = [];
  let jobs = [];
  let holo = null;
  let holoKey = '';
  let boardKey = null;
  let mood = 'idle';
  let chosen = null;
  let mine = [];
  let known = [];
  let shown = null;
  let left = {};
  let plateKey = '';
  const colour = Array.from({ length: DESKS }, () => [0, 0, 0]);
  const actorFor = (spot, look) => {
    // built on first use, then kept
    const key = spot.key + '|' + look;
    let a = cast.get(key);
    if (!a) {
      a = runner(key, spot.x, spot.z, spot.ry, LOOKS[look % LOOKS.length], world, { seat: spot.seat });
      a.root.visible = a.bubble.visible = false;
      root.add(a.root, a.bubble);
      cast.set(key, a);
    }
    return a;
  };
  const desks = d.desks.map((spot, i) => ({ seat: 0, ...spot, key: 'desk' + i, desk: i }));
  const rest = d.rest.map((spot, i) => ({ seat: 0, ...spot, key: 'rest' + i, desk: -1 }));

  /** Gives every job that belongs here a spot, moving people only when they have to. "marks" has the most urgent status of each place, or is null when all jobs are shown everywhere. "projects" has the names of all of them, also those without a job. */
  function setJobs(next, all = next, marks = null, projects = []) {
    shown = [next, all, marks, projects];
    mine = next;
    known = d.overview ? projects : [];
    jobs = d.overview ? all : next;
    const [active, resting] = seating(next, desks.length, rest.length, chosen);
    const was = new Map([...placed].map(([id, p]) => [id, p.spot]));
    for (const p of placed.values()) p.actor.root.visible = p.actor.bubble.visible = false;
    placed.clear();
    for (const [list, spots] of [
      [active, desks],
      [resting, rest],
    ]) {
      const taken = new Set(list.map((j) => was.get(j.id)).filter((x) => spots.includes(x)));
      for (const j of list) {
        let spot = was.get(j.id);
        if (!spots.includes(spot)) {
          spot = spots.find((x) => !taken.has(x));
          taken.add(spot);
        }
        const actor = actorFor(spot, j.look);
        actor.id = j.id;
        actor.root.visible = actor.bubble.visible = true;
        actor.setState(j.status);
        placed.set(j.id, { spot, actor, job: j });
      }
    }
    const wanted = [];
    for (const p of placed.values())
      for (let i = 0; i < Math.min(2, p.job.helpers); i++) if (wanted.length < 5) wanted.push(p.spot.drone);
    while (helpers.length < wanted.length) {
      const h = drone(0, 2.6, 0, world, 1.1);
      h.setState('working');
      root.add(h.root);
      helpers.push(h);
    }
    helpers.forEach((h, i) => {
      h.root.visible = i < wanted.length;
      if (wanted[i]) h.home = wanted[i];
    });
    if (glass) {
      left = moveIn(panes, jobs, !marks);
      for (const w of panes) w.actor.state = w.job?.status ?? 'idle';
    }
    if (plates) drawPlates(marks);
    drawBoard();
    drawProjects();
    extra.jobs?.(jobs);
    frame = -1;
  }
  /** The sign between the windows of a place: its character, a rim in its most urgent status, and how many jobs have no window. */
  function drawPlates(marks) {
    const key = JSON.stringify([marks, left]);
    if (key === plateKey) return;
    plateKey = key;
    plates.draw((c) =>
      d.plates.forEach((p, i) => {
        const id = p[7];
        const [w, h] = PLATE;
        const more = marks ? left[id] : 0;
        c.save();
        c.translate(i * w, 0);
        c.fillStyle = '#0b0a18';
        c.fillRect(0, 0, w, h);
        ink.frame(c, w, h, marks?.[id] ? STATUS_COLOR[marks[id]] : '#4a4668');
        ink.text(c, PLACES[id].sign, w / 2, more ? 14 : h / 2 + 1, 23, marks ? '#ffe6b8' : '#5a5580', 700);
        if (more) {
          c.fillStyle = '#ffb45e';
          c.fillRect(1, h - 12, w - 2, 11);
          c.font = '800 11px ui-monospace, Menlo, Consolas, monospace';
          c.fillStyle = '#17110a';
          c.fillText('+' + Math.min(99, more), w / 2, h - 6);
        }
        c.restore();
      }),
    );
  }
  function drawProjects() {
    const repos = new Map(known.map((name) => [name, 0]));
    for (const j of jobs) repos.set(j.repo, (repos.get(j.repo) ?? 0) + (j.status === 'idle' ? 1 : 3));
    const list = [...repos].sort((a, z) => z[1] - a[1]).slice(0, 6);
    const key = JSON.stringify(list);
    if (key === holoKey) return;
    holoKey = key;
    if (holo) {
      root.remove(holo);
      holo.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    holo = d.projects(list);
    if (holo) root.add(holo);
  }
  function drawBoard() {
    const rows = jobs
      .filter((j) => j.status !== 'idle')
      .sort((a, z) => ORDER[a.status] - ORDER[z.status] || a.started - z.started);
    const key = mood + rows.map((j) => j.code + j.status).join() + jobs.length;
    if (key === boardKey) return;
    boardKey = key;
    d.board.panel.draw((c, w, h) => d.board.draw(c, w, h, rows, mood, jobs));
  }

  let frame = -1;
  const code = (() => {
    const q = rng(31);
    return Array.from({ length: 40 }, () => [1 + ((q() * 3) | 0) * 3, 5 + ((q() * 20) | 0), (q() * 4) | 0]);
  })();
  function drawScreen(panel, status, step, calm) {
    const col = STATUS_COLOR[status];
    panel.power.value = { needs: 0.6, idle: 0.75 }[status] ?? 1.35;
    panel.draw((c, w, h) => {
      c.fillStyle = {
        off: '#05040c',
        idle: '#080a1c',
        working: '#04161a',
        needs: YEL,
        paused: '#0c1830',
        error: '#26040c',
        done: '#04180c',
      }[status];
      c.fillRect(0, 0, w, h);
      if (status === 'working') {
        c.fillStyle = '#0c4a50';
        c.fillRect(0, 0, w, 3);
        c.fillStyle = col;
        c.fillRect(1, 1, 6, 1);
        for (let i = 0; i < 6; i++) {
          const l = code[(i + (step >> 1)) % 40];
          c.fillStyle = [CY, '#ff6fae', '#ffe9a8', '#7d8cff'][l[2]];
          c.fillRect(l[0], 5 + i * 3, i === 5 ? Math.min(l[1], (step % 12) * 3) : l[1], 1);
        }
      } else if (status === 'needs') ink.bits(c, ICON.bang, 10, 3, 2, '#17110a');
      else if (status === 'paused') ink.bits(c, ICON.pause, 10, 3, 2, col);
      else if (status === 'error') {
        ink.bits(c, ICON.cross, 10, 3, 2, col);
        if (!calm) {
          c.fillStyle = col;
          for (let i = 0; i < 4; i++) c.fillRect((step * 7 + i * 11) % w, (step * 5 + i * 6) % h, 5, 1);
        }
      } else if (status === 'idle') {
        c.fillStyle = '#39407e';
        c.fillRect(2, 3, 11, 1);
        c.fillRect(2, 6, 7, 1);
        if (step % 8 < 4) {
          c.fillStyle = col;
          c.fillRect(2, 9, 3, 2);
        }
      }
    });
  }
  /** What you see through a window: someone at a desk, or an empty room while they sit outside. */
  function drawPane(c, { job }, step, calm) {
    const [w, h] = PANE;
    const ink0 = '#0a0716';
    c.fillStyle = ink0;
    c.fillRect(0, 0, w, h);
    if (!job) {
      c.fillStyle = '#161c40';
      for (let i = 0; i < 9; i++) {
        c.fillRect(2 + i, 13 - i, 1, 3);
        c.fillRect(14 + (i >> 1), 15 - i, 1, 2);
      }
      return;
    }
    const st = job.status;
    const col = STATUS_COLOR[st];
    const dim = !calm && ((st === 'needs' && step % 8 < 3) || (st === 'error' && step % 11 < 2));
    const on = st === 'working';
    c.globalAlpha = st === 'idle' ? 0.26 : dim ? 0.36 : 0.6;
    c.fillStyle = col;
    c.fillRect(0, 0, w, h);
    c.globalAlpha = 1;
    c.fillRect(3, 1, 7, 1);
    c.fillStyle = ink0;
    c.fillRect(0, 16, 13, 4);
    c.fillRect(1, 9, 5, 6);
    c.fillRect(3, 15, 1, 1);
    c.fillStyle = col;
    c.fillRect(2, 10, 3, 4);
    if (on) {
      c.fillStyle = ink0;
      c.fillRect(2, 11 + ((step >> 1) % 3), 2, 1);
    }
    if (!placed.has(job.id)) {
      c.fillStyle = ink0;
      c.fillRect(8, 6, 4, 4);
      c.fillRect(7, 11, 6, 6);
      if (st === 'needs') c.fillRect(6, dim ? 4 : 5, 1, 7);
      else if (on) c.fillRect(6, 12 + ((step >> 1) % 2), 2, 1);
    }
    ink.bits(c, STATUS_ICON[st], 14, 6, 1, st === 'idle' ? col : ink0);
    if (job.id === chosen) ink.frame(c, w, h, '#ffffff');
  }
  function drawGlass(step, calm) {
    glass.draw((c) =>
      panes.forEach((w, i) => {
        c.save();
        c.translate((i % 4) * PANE[0], Math.floor(i / 4) * PANE[1]);
        drawPane(c, w, step, calm);
        c.restore();
      }),
    );
  }
  function tick(t, dt, quaternion, calm) {
    const step = Math.floor(t * 7);
    const redraw = step !== frame;
    const first = frame < 0;
    const at = Array(DESKS).fill('off');
    for (const p of placed.values()) if (p.spot.desk >= 0) at[p.spot.desk] = p.job.status;
    if (redraw) {
      frame = step;
      at.forEach((st, i) => {
        if (first || st === 'working' || st === 'error') drawScreen(screens[i].panel, st, step + i * 5, calm);
      });
      if (spare.planes.length && (first || mood !== 'paused')) drawScreen(spare.panel, 'idle', step, calm);
      if (
        glass &&
        (first || (step % 2 === 0 && panes.some((w) => ['working', 'needs', 'error'].includes(w.job?.status))))
      )
        drawGlass(step, calm);
    }
    const k = 1 - Math.exp(-dt * 5);
    at.forEach((st, i) => {
      const c = st === 'off' ? OFF : lin(STATUS_COLOR[st]);
      const p = calm || st !== 'needs' ? 1 : 0.65 + 0.35 * Math.sin(t * 5);
      colour[i] = colour[i].map((v, q) => v + (c[q] * p - v) * k);
      U.uDesk.value[i].set(...colour[i]);
    });
    const calling = mood === 'needs' && hermes.state !== 'needs';
    hermes.tick(t, dt, calling ? 'needs' : hermes.state);
    hermes.face(quaternion, t);
    for (const p of placed.values()) {
      p.actor.tick(t, dt, p.job.status, true);
      p.actor.face(quaternion, t);
    }
    for (const h of helpers) if (h.root.visible) h.tick(t, dt, mood === 'paused' ? 'idle' : 'working');
    const working = jobs.filter((j) => j.status === 'working').length;
    extra.tick?.(t, dt, { working, busy: working > 0 || hermes.state === 'working' });
    if (holo) holo.rotation.y = t * (holo.userData.spin ?? 0.2);
  }
  /** Everyone with a name label. Quiet ones only show theirs when pointed at or chosen. */
  const people = () => [
    { id: 'hermes', actor: hermes },
    ...[...placed].map(([id, p]) => ({ id, actor: p.actor, quiet: p.job.status === 'idle' })),
    ...panes
      .filter((w) => w.job && !placed.has(w.job.id))
      .map((w) => ({ id: w.job.id, actor: w.actor, quiet: w.job.status === 'idle', window: true })),
  ];
  const targets = () => [
    { id: 'hermes', actor: hermes },
    ...[...placed].map(([id, p]) => ({ id, actor: p.actor })),
    ...panes.filter((w) => w.job).map((w) => ({ id: w.job.id, actor: w.actor, window: true })),
    ...doors,
  ];
  /** Where someone sits, to look at them from close by. */
  const spot = (id) => {
    const p = placed.get(id);
    return p ? [p.spot.x, p.spot.seat + 1.15, p.spot.z] : null;
  };
  const choose = (id) => {
    chosen = id;
    frame = -1;
    if (shown && !placed.has(id) && mine.some((j) => j.id === id)) setJobs(...shown);
  }; // whoever you choose gets a seat
  return {
    root,
    view: d.view,
    env: d.env,
    setJobs,
    setHermes: (st) => hermes.setState(st),
    setMood: (next) => {
      mood = next;
    },
    choose,
    spot,
    tick,
    people,
    targets,
    doors,
    windows: () => panes.map((w) => ({ place: w.place, id: w.job?.id ?? '' })),
  };
}

/** Codenames with their status colour, for boards. Lists as many as fit and counts the rest. */
export function names(c, rows, x, y, step, max) {
  const shown = rows.length > max ? max - 1 : rows.length;
  c.font = '700 9px ui-monospace, Menlo, Consolas, monospace';
  c.textAlign = 'left';
  c.textBaseline = 'top';
  rows.slice(0, shown).forEach((j, i) => {
    c.fillStyle = STATUS_COLOR[j.status];
    c.fillRect(x, y + i * step, 5, 5);
    c.fillStyle = '#e4f4ff';
    c.fillText(j.code, x + 9, y + i * step - 2);
  });
  if (rows.length > shown) {
    c.fillStyle = '#ffb45e';
    c.fillText(`+${rows.length - shown}`, x + 9, y + shown * step - 2);
  }
}
