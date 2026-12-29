import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownZone, minutes, nextTime } from '../server/clock.ts';

/** The next five times after this one, as someone in that zone would read them. */
function five(start, every, zone) {
  const all = [];
  let at = Date.parse(start);
  const time = minutes(at, zone);
  for (let i = 0; i < 5; i++) {
    at = nextTime(at, every, time, zone, at);
    all.push(new Date(at).toLocaleString('sv', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }));
  }
  return all.map((t) => t.slice(5));
}
test('the time of day stays the same when the clocks change', () => {
  assert.deepEqual(five('2026-03-27T08:00Z', 'day', 'Europe/Amsterdam'), [
    '03-28 09:00',
    '03-29 09:00',
    '03-30 09:00',
    '03-31 09:00',
    '04-01 09:00',
  ]);
  assert.deepEqual(
    five('2026-03-06T07:30Z', 'day', 'America/New_York'),
    ['03-07 02:30', '03-08 03:30', '03-09 02:30', '03-10 02:30', '03-11 02:30'],
    'a time that is skipped comes an hour later, that day only',
  );
  assert.deepEqual(
    five('2026-10-30T05:30Z', 'day', 'America/New_York'),
    ['10-31 01:30', '11-01 01:30', '11-02 01:30', '11-03 01:30', '11-04 01:30'],
    'a time that comes twice counts once',
  );
  assert.deepEqual(five('2026-10-23T08:00Z', 'week', 'Europe/London')[0], '10-30 09:00');
});
test('weekdays leave out the weekend, also far from Greenwich', () => {
  assert.deepEqual(five('2026-12-31T08:00Z', 'weekday', 'Europe/Amsterdam'), [
    '01-01 09:00',
    '01-04 09:00',
    '01-05 09:00',
    '01-06 09:00',
    '01-07 09:00',
  ]);
  assert.deepEqual(five('2026-12-31T20:00Z', 'weekday', 'Pacific/Auckland').slice(0, 2), [
    '01-04 09:00',
    '01-05 09:00',
  ]);
});
test('what was missed is not made up for', () => {
  const at = Date.parse('2026-01-05T09:00Z'); // a Monday
  const now = Date.parse('2026-12-29T08:00Z');
  assert.equal(new Date(nextTime(at, 'day', 540, 'UTC', now)).toISOString(), '2026-12-29T09:00:00.000Z');
  assert.equal(new Date(nextTime(at, 'week', 540, 'UTC', now)).toISOString(), '2027-01-04T09:00:00.000Z');
  assert.equal(nextTime(at, '', 540, 'UTC', now), 0);
});
test('only real zones are known', () => {
  assert.ok(knownZone('Asia/Tokyo') && knownZone('UTC'));
  assert.ok(!knownZone('Nowhere/Else') && !knownZone(''));
});
