// Draws the place you are looking at: camera, brightness, frame rate and picking people.
import * as THREE from 'three';
import { DESKS, G, lin } from './kit.js';
import { Post, U } from './engine.js';
import { STATUS_COLOR } from './cast.js';
import { createPlace } from './place.js';
import { el as make } from './dom.js';
import { URGENT } from './seats.js';
import { PLACES as ABOUT } from './places.js';
import { alley } from './alley.js';
import { room } from './room.js';
import { street } from './street.js';

const PLACES = { street, room, alley }; // built the first time you go there

const MOODS = {
  idle: {
    fps: 12,
    lit: 0.72,
    stat: 0.1,
    sat: 0.95,
    haze: '#4a2fb0',
    sign: 0.8,
    sign2: 0.6,
    warm: 0.7,
    screen: 0.4,
    bulbs: 0.8,
    town: 0.75,
    rain: 0.6,
  },
  working: {
    fps: 30,
    lit: 1,
    stat: 0.14,
    sat: 1,
    haze: '#a02ad8',
    sign: 1.1,
    sign2: 1,
    warm: 1.05,
    screen: 1,
    bulbs: 1.1,
    town: 1,
    rain: 1,
  },
  needs: {
    fps: 30,
    lit: 0.62,
    stat: 0.8,
    sat: 1,
    haze: '#b08a10',
    sign: 0.5,
    sign2: 0.45,
    warm: 0.7,
    screen: 0.9,
    bulbs: 0.5,
    town: 0.55,
    rain: 0.7,
  },
  paused: {
    fps: 30,
    lit: 0.6,
    stat: 0.3,
    sat: 0.3,
    haze: '#3a62c8',
    sign: 0.6,
    sign2: 0.5,
    warm: 0.5,
    screen: 0.7,
    bulbs: 0.6,
    town: 0.5,
    rain: 1,
  },
  error: {
    fps: 24,
    lit: 0.62,
    stat: 0.65,
    sat: 0.97,
    haze: '#c01030',
    sign: 0.6,
    sign2: 0.4,
    warm: 0.45,
    screen: 0.9,
    bulbs: 0.6,
    town: 0.5,
    rain: 0.8,
  },
  away: {
    fps: 4,
    lit: 0.4,
    stat: 0,
    sat: 0.25,
    haze: '#30304a',
    sign: 0.12,
    sign2: 0.12,
    warm: 0.25,
    screen: 0.1,
    bulbs: 0.1,
    town: 0.25,
    rain: 0.5,
  },
};

const DARK = [0.012, 0.014, 0.04];
const MOST_PIXELS = 5_000_000; // in very large windows the picture gets a little softer instead of ever more expensive

export function createStage(canvas, labels, { start, onPick, onVisit, onGo, onLite }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  renderer.info.autoReset = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const post = new Post(renderer);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 120);
  const built = {};
  let place = null;
  let view = null;
  let where = '';
  let bound = ''; // where it goes to, while the door is still opening
  let shown = null;
  let mood = 'idle';
  let level = 0;
  let lite = false;
  let chosen = null;
  let over = null;
  let leaving = 0;
  let time = 0;
  let speed = 1;
  let awake = 0;
  let last = 0;
  let size = [1, 1];
  const cur = {};
  const tags = new Map();
  const cam = {};
  const lamps = Object.keys(ABOUT).map((id) => ({ id, status: '', c: [0, 0, 0] }));
  // Frames are only asked for when there is something to draw: not behind the board, not once a paused picture stands still, and not all the time when little moves.
  let timer = 0;
  let planned = false;
  let rested = false;
  let seen = 0;
  const plan = (ms = 0) => {
    if (planned) return;
    planned = true;
    if (ms > 40)
      timer = setTimeout(() => {
        timer = 0;
        requestAnimationFrame(loop);
      }, ms - 20);
    else requestAnimationFrame(loop);
  };
  const wake = (ms = 900) => {
    awake = Math.max(awake, performance.now() + ms);
    if (timer) {
      clearTimeout(timer);
      timer = 0;
      planned = false;
    }
    plan();
  };

  function layout() {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement;
    if (!w || !h) return;
    seen = devicePixelRatio;
    const dpr = Math.min(seen || 1, lite ? 1 : 1.75, Math.sqrt(MOST_PIXELS / (w * h)));
    size = [w, h];
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    post.size(Math.round(w * dpr), Math.round(h * dpr), lite ? 0 : seen >= 1.5 ? 2 : 4);
    wake();
  }
  function frame() {
    const [w, h] = size;
    const top = Math.min(64, h * 0.12);
    const bottom = Math.min(56, h * 0.1); // room for the bars over the picture
    const H = Math.max((view.h * h) / (h - top - bottom), (view.w * h) / w) / cam.zoom;
    const W = (H * w) / h;
    camera.left = -W / 2;
    camera.right = W / 2;
    camera.top = H / 2;
    camera.bottom = -H / 2;
    camera.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
    const a = THREE.MathUtils.degToRad(cam.yaw);
    const p = THREE.MathUtils.degToRad(cam.pitch);
    const near = Math.max(0, Math.min(1, cam.zoom - 1));
    const [x, y, z] = view.target.map((v0, i) => v0 + (cam.at[i] - v0) * near); // zooming in heads for the people, for one of them, or for the door you are going through
    camera.position.set(x + Math.sin(a) * Math.cos(p) * 50, y + Math.sin(p) * 50, z + Math.cos(a) * Math.cos(p) * 50);
    camera.lookAt(x, y, z);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    U.uPx.value = post.main.height / H;
  }
  function light(dt) {
    const S = MOODS[mood];
    const k = 1 - Math.exp(-dt * 5);
    const g = U.uG.value;
    const to = (key, v) => (cur[key] = (cur[key] ?? v) + (v - (cur[key] ?? v)) * k);
    const t = time;
    const still = calm.matches;
    const pulse = still ? 1 : 0.62 + 0.38 * Math.sin(t * 5);
    const flicker = still
      ? 1
      : mood === 'error'
        ? Math.sin(t * 9) + Math.sin(t * 5.3) > 0.9
          ? 0.45
          : 1
        : Math.sin(t * 1.3) * Math.sin(t * 7.1) > 0.93
          ? 0.7
          : 1;
    g[G.SIGN] = to('sign', S.sign);
    g[G.SIGN2] = to('sign2', S.sign2) * flicker;
    g[G.WARM] = to('warm', S.warm);
    g[G.SCREEN] = to('screen', S.screen);
    g[G.LANTERN] = to('bulbs', S.bulbs);
    g[G.TOWN] = to('town', S.town);
    const tank = to('tank', level * 8);
    for (let i = 0; i < 8; i++) g[G.TANK + i] = 0.05 + 1.05 * Math.max(0, Math.min(1, tank - i));
    g[G.ALERT] = to('alert', mood === 'needs' ? 1 : 0.035) * (mood === 'needs' ? 0.32 + pulse * 0.28 : 1);
    g[G.BLINK] = still ? 0.8 : Math.sin(t * (mood === 'working' ? 6 : 2.2)) > 0 ? 1.1 : 0.12;
    const amount = to('stat', S.stat) * (mood === 'needs' ? 0.55 + pulse * 0.45 : 1);
    const c = lin(STATUS_COLOR[mood] ?? '#7d8cff');
    const h = lin(S.haze);
    U.uStat.value.set(to('r', c[0]) * amount, to('g', c[1]) * amount, to('b', c[2]) * amount);
    g[G.STATUS] = 0.5 + amount * 0.9;
    lamps.forEach((l, i) => {
      const c = l.status ? lin(STATUS_COLOR[l.status]) : DARK;
      const p = l.status === 'needs' && !still ? 0.65 + 0.35 * Math.sin(t * 5) : 1;
      l.c = l.c.map((v0, q) => v0 + (c[q] * p - v0) * k);
      U.uDesk.value[DESKS + i].set(...l.c);
    });
    U.uLit.value = to('lit', S.lit);
    U.uGloss.value = lite ? 0 : place.env.gloss;
    U.uWet.value = lite ? 0 : place.env.wet;
    U.uRain.value = place.env.rain * to('rain', S.rain);
    const u = post.comp.uniforms;
    u.uSat.value = to('sat', S.sat);
    u.uHaze.value.set(to('hr', h[0]), to('hg', h[1]), to('hb', h[2]));
    u.uGlitch.value = still ? 0 : to('glitch', mood === 'error' ? 0.6 : 0);
    u.uT.value = t;
  }
  const v = new THREE.Vector3();
  const sign = document.createElement('p');
  sign.hidden = true;
  labels.append(sign);
  function label() {
    const people = place.people().filter((p) => !p.quiet || p.id === chosen || p.id === over);
    const live = new Set(people.map((p) => p.id));
    for (const [id, { el }] of tags)
      if (!live.has(id)) {
        el.remove();
        tags.delete(id);
      }
    const rank = (p) => (p.id === chosen ? -1 : URGENT.indexOf(p.actor.state));
    const taken = []; // where names would overlap, the more urgent one is shown
    for (const { id, actor, window: pane } of people.sort((a, z) => rank(a) - rank(z))) {
      let tag = tags.get(id);
      if (!tag) {
        const el = document.createElement('button');
        el.type = 'button';
        el.addEventListener('click', () => (tag.pane ? onVisit : onPick)(id));
        labels.append(el);
        tag = { el, w: 0, h: 0, off: false };
        tags.set(id, tag);
      }
      tag.pane = pane;
      const { el } = tag;
      const name = id === 'hermes' ? 'HERMES' : (names.get(id) ?? '');
      if (el.textContent !== name) {
        el.textContent = name;
        tag.w = el.offsetWidth;
        tag.h = el.offsetHeight;
      }
      if (el.dataset.status !== actor.state) el.dataset.status = actor.state;
      const on = String(id === chosen);
      if (el.getAttribute('aria-pressed') !== on) el.setAttribute('aria-pressed', on);
      v.copy(actor.root.position);
      v.y += actor.iconY + 0.46;
      v.project(camera);
      const x = (v.x * 0.5 + 0.5) * size[0];
      const y = (0.5 - v.y * 0.5) * size[1];
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      const off = taken.some(
        (q) => Math.abs(q.x - x) < (q.w + tag.w) / 2 - 3 && Math.abs(q.y - y) < (q.h + tag.h) / 2 - 3,
      );
      if (off !== tag.off) {
        tag.off = off;
        el.style.visibility = off ? 'hidden' : '';
      }
      if (!off) taken.push({ x, y, w: tag.w, h: tag.h });
    }
    const way = place.doors.find((q) => q.id === over);
    if (sign.hidden === !!way) sign.hidden = !way;
    if (way) {
      const [status, now] = news(way.to) ?? [];
      const key = `${way.label} ${status} ${now}`;
      if (sign.dataset.key !== key) {
        sign.dataset.key = key;
        const p = ABOUT[way.to];
        sign.replaceChildren(
          way.label,
          make('small', {}, `${p.what}: ${p.hint[0].toLowerCase()}${p.hint.slice(1)}`),
          now ? make('i', { 'data-status': status }, now) : '',
        );
      }
      v.set(...way.at).project(camera);
      const half = sign.offsetWidth / 2 + 8;
      sign.style.transform = `translate(${Math.max(half, Math.min(size[0] - half, (v.x * 0.5 + 0.5) * size[0])).toFixed(1)}px, ${((0.5 - v.y * 0.5) * size[1]).toFixed(1)}px) translate(-50%, -50%)`;
    }
  }
  let news = () => null;
  let stood = '';
  let names = new Map();
  const perf = { n: 0, since: performance.now(), slow: 0, chosen: false };
  function loop(now) {
    planned = false;
    if (rested || now - last > 3000) {
      rested = false;
      last = now;
      perf.n = 0;
      perf.since = now;
    }
    if (canvas.closest('[hidden]') || (mood === 'paused' && speed === 0 && now > awake)) {
      rested = true;
      return;
    }
    if (devicePixelRatio !== seen) layout(); // it moved to another screen, or the page was zoomed
    const fps = now < awake ? Math.max(30, MOODS[mood].fps) : MOODS[mood].fps;
    const due = now - last >= 1000 / fps - 3;
    plan(1000 / fps - (due ? 0 : now - last));
    if (due) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      speed += ((mood === 'paused' ? 0 : 1) - speed) * (1 - Math.exp(-dt * 4));
      if (speed < 0.004) speed = 0;
      const step = dt * speed * (calm.matches ? 0.35 : 1);
      time += step;
      U.uTime.value = time;
      const ease = 1 - Math.exp(-dt * 10);
      cam.yaw += (cam.tYaw - cam.yaw) * ease;
      cam.pitch += (cam.tPitch - cam.pitch) * ease;
      cam.zoom += (cam.tZoom - cam.zoom) * ease;
      const aim = cam.aim ?? view.focus;
      cam.at = cam.at && cam.zoom > 1.05 ? cam.at.map((v0, i) => v0 + (aim[i] - v0) * ease) : aim;
      frame();
      light(dt);
      place.tick(time, dt, camera.quaternion, calm.matches);
      label();
      renderer.info.reset();
      post.render(scene, camera, place.root, lite);
      perf.n++;
    }
    if (now - perf.since > 1000) {
      // a weak or missing GPU gets the light version without being asked
      perf.slow = perf.n > 1 && (perf.n * 1000) / (now - perf.since) < fps * 0.6 ? perf.slow + 1 : 0;
      perf.n = 0;
      perf.since = now;
      if (perf.slow >= 4 && !lite && !perf.chosen) {
        api.setLite(true);
        onLite();
      }
    }
  }

  const pointers = new Map();
  let moved = 0;
  let pinch = 0;
  const ray = new THREE.Raycaster();
  const hitAt = new THREE.Vector3();
  const clamp = () => {
    cam.tYaw = Math.max(view.yaw - view.yawRange, Math.min(view.yaw + view.yawRange, cam.tYaw));
    cam.tPitch = Math.max(18, Math.min(58, cam.tPitch));
    cam.tZoom = Math.max(0.8, Math.min(3.4, cam.tZoom));
    wake();
  };
  const hit = (e) => {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
      camera,
    );
    let best = null;
    let near = Infinity;
    for (const { id, actor, window: pane } of place.targets())
      if (ray.ray.intersectBox(actor.hit, hitAt)) {
        const d = hitAt.distanceTo(ray.ray.origin);
        if (d < near) {
          near = d;
          best = { id, pane };
        }
      }
    return best;
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    moved = 0;
    pinch = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    const q = pointers.get(e.pointerId);
    if (!q) {
      const id = e.pointerType === 'touch' ? null : (hit(e)?.id ?? null);
      canvas.style.cursor = id ? 'pointer' : 'grab';
      if (id !== over) {
        over = id;
        wake(200);
      }
      return;
    }
    const dx = e.clientX - q[0];
    const dy = e.clientY - q[1];
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 2) {
      const [a, z] = [...pointers.values()];
      const l = Math.hypot(a[0] - z[0], a[1] - z[1]);
      if (pinch) cam.tZoom *= l / pinch;
      pinch = l;
    } else {
      cam.tYaw -= dx * 0.3;
      cam.tPitch += dy * 0.2;
      canvas.style.cursor = 'grabbing';
    }
    clamp();
  });
  const up = (e) => {
    if (pointers.delete(e.pointerId) && moved < 6 && e.type === 'pointerup') {
      const { id, pane } = hit(e) ?? {};
      if (id?.startsWith('to:')) onGo(id.slice(3));
      else if (id) (pane ? onVisit : onPick)(id);
    }
    pinch = 0;
    canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => {
    if (over) {
      over = null;
      wake(200);
    }
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      cam.tZoom *= Math.exp(-e.deltaY * 0.0014);
      clamp();
    },
    { passive: false },
  );
  canvas.addEventListener('keydown', (e) => {
    const m = {
      ArrowLeft: () => {
        cam.tYaw -= 8;
      },
      ArrowRight: () => {
        cam.tYaw += 8;
      },
      ArrowUp: () => {
        cam.tPitch += 5;
      },
      ArrowDown: () => {
        cam.tPitch -= 5;
      },
      '+': () => {
        cam.tZoom *= 1.2;
      },
      '=': () => {
        cam.tZoom *= 1.2;
      },
      '-': () => {
        cam.tZoom /= 1.2;
      },
    }[e.key];
    if (m) {
      e.preventDefault();
      m();
      clamp();
    }
  });
  new ResizeObserver(layout).observe(canvas.parentElement);
  calm.addEventListener('change', () => wake());
  canvas.addEventListener('webglcontextrestored', () => {
    renderer.setClearColor(0x000000, 0);
    wake();
  }); // three.js forgets this one, and the haze behind the scene would stay black

  /** Looks at someone from close by. */
  function visit(id) {
    const at = place.spot(id);
    if (!at) return;
    cam.aim = at;
    cam.tZoom = 2;
    if (calm.matches) {
      cam.zoom = 2;
      cam.at = at;
    }
    wake(900);
  }
  function arrive(name, who) {
    where = name;
    over = null;
    if (place) scene.remove(place.root);
    place = built[where] ??= createPlace(PLACES[where]);
    view = place.view;
    scene.add(place.root);
    U.uClip.value = place.env.clip;
    place.choose(chosen);
    Object.assign(cam, {
      aim: null,
      at: null,
      yaw: view.yaw,
      pitch: view.pitch,
      zoom: 1,
      tYaw: view.yaw,
      tPitch: view.pitch,
      tZoom: 1,
    });
    cur.glitch = 0.9;
    if (shown) api.update(...shown);
    if (who) visit(who);
    wake(1500);
  }
  const api = {
    /** Goes to a place, through the door when there is one, and up to someone there if you say who. Returns the place's name. */
    go(name, who = '') {
      const next = Object.hasOwn(PLACES, name ?? '') ? name : 'street';
      bound = next;
      clearTimeout(leaving);
      wake();
      if (who && next === where) {
        visit(who);
        return next;
      }
      const way = place?.doors.find((q) => q.to === next);
      if (way && !calm.matches) {
        cam.aim = way.at;
        cam.tZoom = 3.4;
        wake(900);
        leaving = setTimeout(() => arrive(next, who), 380);
      } else arrive(next, who);
      return next;
    },
    /** "look" says for a place which jobs are in it, and its mood. "tell" gives its most urgent status, with words, or null when there is nothing to tell. "mixed" is true when every place shows all jobs. */
    update(state, look, nextLevel, tell, mixed) {
      shown = [state, look, nextLevel, tell, mixed];
      news = tell;
      for (const l of lamps) l.status = tell(l.id)?.[0] ?? '';
      const here = look(where);
      mood = here.mood;
      level = nextLevel;
      names = new Map(state.jobs.map((j) => [j.id, j.code]));
      place.setMood(mood);
      place.setHermes(state.hermes.status);
      const marks = mixed ? null : Object.fromEntries(lamps.map((l) => [l.id, l.status]));
      place.setJobs(here.jobs, state.jobs, marks, state.repos);
      const now = JSON.stringify([
        where,
        mood,
        state.hermes.status,
        here.jobs.map((j) => [j.id, j.status, j.helpers]),
        lamps.map((l) => l.status),
        state.repos.length,
      ]);
      if (now !== stood) {
        stood = now;
        wake(1500);
      }
    }, // most news changes nothing here, so it gets no extra frames
    choose(id) {
      chosen = id;
      place.choose(id);
      wake(300);
    },
    setLite(on, byHand = false) {
      lite = on;
      perf.chosen ||= byHand;
      layout();
    },
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      mood,
      speed,
      lite,
      where,
      bound,
      zoom: cam.tZoom,
      near:
        place
          .people()
          .filter((p) => cam.aim && place.spot(p.id)?.join() === cam.aim.join())
          .map((p) => p.id)[0] ?? '',
      windows: place.windows(),
    }),
  };
  api.go(start);
  layout();
  return api;
}
