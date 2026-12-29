// When a card that repeats starts again. It keeps the time on the clock where you are, also when the clocks change.
export type Every = '' | 'day' | 'weekday' | 'week';
export const EVERY: readonly Every[] = ['', 'day', 'weekday', 'week'];

export function knownZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
/** The date and time on the clock in a zone, written as if it were in UTC, so it can be reckoned with. */
function onTheClock(at: number, zone: string): number {
  const p: Record<string, number> = {};
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at);
  for (const { type, value } of parts) p[type] = Number(value);
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute);
}
/** The other way around. A time that is skipped when the clocks go forward becomes the one an hour later. */
function moment(clock: number, zone: string): number {
  const first = clock - (onTheClock(clock, zone) - clock);
  const off = (at: number): number => onTheClock(at, zone) - at;
  const second = clock - off(first);
  return off(second) === off(first) ? second : Math.max(first, second);
}
/** Minutes after midnight on the clock in a zone. */
export function minutes(at: number, zone: string): number {
  return Math.floor((onTheClock(at, zone) % 86_400_000) / 60_000);
}
/** The first time after "now" that it is due again. "time" is in minutes after midnight, and "last" is when it was due before. */
export function nextTime(last: number, every: Every, time: number, zone: string, now: number): number {
  if (!every) return 0;
  const DAY = 86_400_000;
  const step = every === 'week' ? 7 : 1;
  let day = Math.floor(onTheClock(last, zone) / DAY);
  // After a long time away, this goes straight to the days around now.
  const behind = Math.floor((now - last) / DAY) - 2;
  if (behind > 0) day += Math.floor(behind / step) * step;
  for (;;) {
    day += step;
    const weekday = (day + 4) % 7; // 1 January 1970 was a Thursday
    if (every === 'weekday' && (weekday === 0 || weekday === 6)) continue;
    const at = moment(day * DAY + time * 60_000, zone);
    if (at > now) return at;
  }
}
