import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alsoThere, building } from '../web/src/places.js';
import { moveIn, seating } from '../web/src/seats.js';

const job = (id, status, place = 'room', n = 0) => ({ id, status, place, started: n, updated: n });
const ids = (list) => list.map((j) => j.id).join(' ');
const house = () =>
  ['room', 'room', 'street', 'alley', 'room', 'room', 'street', 'alley', 'street', 'alley', 'street', 'alley'].map(
    (place) => ({ place, job: null }),
  );
const lit = (panes, place) =>
  panes
    .filter((w) => w.place === place && w.job)
    .map((w) => w.job.id)
    .sort()
    .join(' ');

test('active jobs get the desks, finished and then quiet ones the other seats', () => {
  const jobs = [
    job('quiet', 'idle', 'room', 9),
    job('paused', 'paused'),
    job('done', 'done', 'room', 1),
    job('needs', 'needs'),
    job('later', 'working', 'room', 5),
    job('sooner', 'working', 'room', 2),
  ];
  const [active, resting] = seating(jobs, 5, 4, '');
  assert.equal(ids(active), 'needs sooner later paused');
  assert.equal(ids(resting), 'done quiet');
});
test('whoever you choose gets a seat, also when they are all taken', () => {
  const many = Array.from({ length: 7 }, (_, i) => job('w' + i, 'working', 'room', i));
  const quiet = Array.from({ length: 6 }, (_, i) => job('q' + i, 'idle', 'room', i));
  assert.equal(ids(seating([...many, ...quiet], 5, 3, '')[0]), 'w0 w1 w2 w3 w4');
  assert.equal(ids(seating([...many, ...quiet], 5, 3, 'w6')[0]), 'w0 w1 w2 w3 w6');
  assert.equal(ids(seating([...many, ...quiet], 5, 3, 'q0')[1]), 'q5 q4 q0');
  assert.equal(ids(seating([...many, ...quiet], 5, 3, 'elsewhere')[1]), 'q5 q4 q3');
});
test('each place has windows of its own, for its most urgent jobs', () => {
  const panes = house();
  const jobs = [
    ...Array.from({ length: 6 }, (_, i) => job('b' + i, i === 5 ? 'needs' : i < 2 ? 'idle' : 'working', 'room', i)),
    job('c', 'done', 'street'),
    job('r', 'idle', 'alley'),
  ];
  assert.deepEqual(moveIn(panes, jobs, false), { room: 2, street: 0, alley: 0 });
  assert.equal(lit(panes, 'room'), 'b2 b3 b4 b5');
  assert.equal(lit(panes, 'street'), 'c');
  assert.equal(lit(panes, 'alley'), 'r');
});
test('nobody changes windows while they are listed', () => {
  const panes = house();
  const a = job('a', 'working', 'room', 1);
  const b = job('b', 'working', 'room', 2);
  moveIn(panes, [a, b], false);
  const at = panes.findIndex((w) => w.job?.id === 'b');
  moveIn(panes, [{ ...b, status: 'done' }, job('new', 'needs', 'room', 3)], false);
  assert.equal(panes[at].job.id, 'b');
  assert.equal(panes[at].job.status, 'done');
  assert.equal(lit(panes, 'room'), 'b new');
});
test('with all jobs everywhere, any window will do, and going back sorts them again', () => {
  const panes = house();
  const jobs = Array.from({ length: 14 }, (_, i) => job('j' + i, 'working', 'alley', i));
  assert.deepEqual(moveIn(panes, jobs, true), { '': 2 });
  assert.equal(panes.filter((w) => w.job).length, 12);
  assert.deepEqual(moveIn(panes, jobs, false), { room: 0, street: 0, alley: 10 });
  assert.equal(lit(panes, 'room') + lit(panes, 'street'), '');
  assert.equal(panes.filter((w) => w.job).length, 4);
});
test('tells who is building in the same project, and nobody else', () => {
  const at = (id, status, place, repo) => ({ ...job(id, status, place), repo, code: id.toUpperCase() });
  const jobs = [
    at('kite', 'needs', 'room', 'shop'),
    at('moth', 'paused', 'room', 'shop'),
    at('halo', 'working', 'street', 'shop'),
    at('lynx', 'working', 'alley', 'shop'),
    at('nova', 'done', 'room', 'shop'),
    at('ember', 'working', 'room', 'api'),
    at('raven', 'working', 'room', ''),
  ];
  assert.equal(ids(building(jobs, 'shop')), 'kite moth');
  assert.equal(ids(building(jobs, 'shop', 'kite')), 'moth');
  assert.equal(ids(building(jobs, '')), '');
  assert.equal(alsoThere(building(jobs, 'shop')), 'KITE, MOTH are building');
  assert.equal(alsoThere(building(jobs, 'api')), 'EMBER is building');
});
