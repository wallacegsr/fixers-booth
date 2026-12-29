// Who gets which seat and which window. No drawing here.
/** What matters most comes first. */
export const URGENT = ['needs', 'error', 'working', 'paused', 'done', 'idle'];
export const ORDER = Object.fromEntries(URGENT.map((s, i) => [s, i]));
const urgent = (a, z) => ORDER[a.status] - ORDER[z.status];

/** The first few of a list. The chosen job is always among them, if it is in the list at all. */
function first(list, n, chosen) {
  const some = list.slice(0, n);
  const i = list.findIndex((j) => j.id === chosen);
  if (n && i >= n) some[n - 1] = list[i];
  return some;
}

/** Active jobs sit at the desks. Finished ones, and then quiet ones, take the other seats. */
export function seating(jobs, desks, rest, chosen) {
  const of = (test, by) => jobs.filter((j) => test(j.status)).sort(by);
  const newest = (a, z) => z.updated - a.updated;
  return [
    first(
      of(
        (s) => ORDER[s] < ORDER.done,
        (a, z) => urgent(a, z) || a.started - z.started,
      ),
      desks,
      chosen,
    ),
    first([...of((s) => s === 'done', newest), ...of((s) => s === 'idle', newest)], rest, chosen),
  ];
}

/**
 * Gives jobs a window: the most urgent first, and nobody moves while they are listed. A window belongs to one place,
 * unless the jobs of all places are mixed. Returns per place how many jobs have no window.
 */
export function moveIn(panes, jobs, mixed) {
  const left = {};
  const groups = mixed
    ? [['', panes, jobs]]
    : [...new Set(panes.map((w) => w.place))].map((p) => [
        p,
        panes.filter((w) => w.place === p),
        jobs.filter((j) => j.place === p),
      ]);
  for (const [place, own, all] of groups) {
    const list = [...all].sort((a, z) => urgent(a, z) || z.updated - a.updated).slice(0, own.length);
    const waiting = new Map(list.map((j) => [j.id, j]));
    left[place] = all.length - list.length;
    for (const w of own) {
      w.job = waiting.get(w.job?.id) ?? null;
      if (w.job) waiting.delete(w.job.id);
    }
    for (const j of [...waiting.values()].sort((a, z) => urgent(a, z) || a.started - z.started))
      own.find((w) => !w.job).job = j;
  }
  return left;
}
