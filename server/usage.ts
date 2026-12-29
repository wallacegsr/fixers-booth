// How much of a subscription is used. Providers send this along with their replies, so nothing extra is asked of them.
import { clean, type Plan } from './store.ts';

const num = (v: unknown): number => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : NaN;
};
const percent = (v: number): number => Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
/** Providers write a moment in seconds, in milliseconds or as a date. */
const moment = (v: unknown): number => {
  const n = num(v);
  if (!Number.isNaN(n)) return n > 1e11 ? n : n > 1e9 ? n * 1000 : 0;
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? 0 : t;
};
export function span(minutes: number): string {
  if (!(minutes > 0)) return 'Limit';
  if (minutes >= 40_000 && minutes <= 45_000) return 'Month';
  if (minutes >= 10_000 && minutes <= 10_160) return 'Week';
  if (minutes % 1440 === 0) return minutes === 1440 ? 'Day' : `${minutes / 1440} days`;
  return minutes >= 60 ? `${Math.round(minutes / 60)} hours` : `${minutes} min`;
}
type Meters = Plan['meters'];
/** ChatGPT, from the headers of a reply (x-codex-primary-used-percent and so on) or from a message on an open connection. */
function chatgpt(h: Record<string, unknown>): Meters {
  return ['primary', 'secondary'].flatMap((k) => {
    const used = num(h[`x-codex-${k}-used-percent`]);
    const minutes = num(h[`x-codex-${k}-window-minutes`]);
    return Number.isNaN(used) || (!used && !(minutes > 0))
      ? []
      : [{ label: span(minutes), percent: percent(used), resets: moment(h[`x-codex-${k}-reset-at`]) }];
  });
}
/** Copilot writes "ent=300&rem=71.5&rst=2026-01-01": what you may use, the percentage that is left, and when it starts over. */
function copilot(h: Record<string, unknown>): Meters {
  const read = (label: string, ...names: string[]): Meters => {
    const v = names.map((n) => h[n]).find((x) => typeof x === 'string' && x);
    if (!v) return [];
    const q = new URLSearchParams(String(v));
    const left = num(q.get('rem') ?? '');
    return q.get('ent') === '-1' || Number.isNaN(left)
      ? []
      : [{ label, percent: percent(100 - left), resets: moment(q.get('rst') ?? '') }];
  };
  const paid = read('Month', 'x-quota-snapshot-premium_models', 'x-quota-snapshot-premium_interactions');
  return [
    ...read('Session', 'x-usage-ratelimit-session'),
    ...read('Week', 'x-usage-ratelimit-weekly'),
    ...(paid.length ? paid : read('Month', 'x-quota-snapshot-chat')),
  ];
}
/** What the plugin in OpenCode saw. */
export function seen(provider: unknown, headers: unknown, at: unknown): Plan | null {
  if (!headers || typeof headers !== 'object') return null;
  const h = headers as Record<string, unknown>;
  const when = num(at) || Date.now();
  const plan =
    provider === 'openai'
      ? { id: 'openai', name: 'ChatGPT', meters: chatgpt(h) }
      : provider === 'github-copilot'
        ? { id: 'github-copilot', name: 'GitHub Copilot', meters: copilot(h) }
        : null;
  return plan?.meters.length ? { ...plan, at: when } : null;
}
/** Claude Code tells OpenCode how full each window is, as a fraction. OpenCode passes it on when a step ends. */
export function claude(native: any, at: number): Plan | null {
  const windows = native?.rateLimit?.unifiedWindows;
  if (!windows || typeof windows !== 'object') return null;
  const names: Record<string, string> = {
    five_hour: '5 hours',
    seven_day: 'Week',
    seven_day_opus: 'Week, Opus',
    seven_day_sonnet: 'Week, Sonnet',
  };
  const meters = Object.entries(windows as Record<string, any>).flatMap(([k, w]) => {
    const used = num(w?.utilization);
    return Number.isNaN(used)
      ? []
      : [
          {
            label: names[k] ?? clean(k.replaceAll('_', ' '), 40),
            percent: percent(used * 100),
            resets: moment(w.resetsAt),
          },
        ];
  });
  return meters.length ? { id: 'claude', name: 'Claude', meters: meters.slice(0, 6), at } : null;
}
/**
 * Asks Claude Code how much of the plan is used by now, everywhere: the same numbers as its /usage. This is a question to Claude Code
 * itself and not a prompt, so no model is involved and it costs no tokens. It gets no tools, no settings and no hooks, and saves nothing.
 */
export const ASK_CLAUDE = `c=$OPENCODE_CLAUDE_PATH; [ -x "$c" ] || c=$(command -v claude) || c=$HOME/.local/bin/claude; [ -x "$c" ] || exit 3
cd / && unset CLAUDE_CODE_SIMPLE && export DISABLE_AUTOUPDATER=1 && printf '%s\\n' "$1" | "$c" -p --input-format stream-json --output-format stream-json --verbose --strict-mcp-config --no-session-persistence --setting-sources '' --tools '' 2>/dev/null`;
export const QUESTION = JSON.stringify({
  type: 'control_request',
  request_id: 'booth',
  request: { subtype: 'get_usage', skip_behaviors: true },
});
/** Its answer, or why there is none. */
export function answered(code: number, out: string, at: number): Plan | string {
  if (code === 3) return 'Claude Code was not found in the OpenCode container.';
  let r: any;
  for (const l of out.split('\n'))
    try {
      const m = JSON.parse(l);
      if (m.type === 'control_response' && m.response?.request_id === 'booth') r = m.response;
    } catch {
      /* not for us */
    }
  if (!r) return code === -1 ? 'Claude Code took too long to answer.' : 'Claude Code did not answer.';
  if (r.subtype !== 'success') return 'This Claude Code is too old to ask. Update it in the OpenCode container.';
  const limits = r.response?.rate_limits;
  if (!limits)
    return r.response?.rate_limits_available
      ? 'Claude Code could not get the numbers just now.'
      : 'Claude Code is not signed in with a subscription, or with a token that may not see how much is used.';
  if (!Array.isArray(limits.model_scoped)) return 'Claude Code could not get new numbers just now.'; // from its cache, up to an hour old
  const row = (label: string, w: any): Meters => {
    const used = num(w?.utilization);
    return Number.isNaN(used) ? [] : [{ label, percent: percent(used), resets: moment(w.resets_at) }];
  };
  const meters = [
    ...row('5 hours', limits.five_hour),
    ...row('Week', limits.seven_day),
    ...row('Week, Opus', limits.seven_day_opus),
    ...row('Week, Sonnet', limits.seven_day_sonnet),
    ...limits.model_scoped.flatMap((m: any) => row(`Week, ${clean(m?.display_name, 40)}`, m)),
    ...(limits.extra_usage?.is_enabled ? row('Usage credits', limits.extra_usage) : []),
  ].filter((m, i, all) => all.findIndex((x) => x.label === m.label) === i);
  return meters.length
    ? { id: 'claude', name: 'Claude', meters: meters.slice(0, 6), at }
    : 'Claude Code did not say how much is used.';
}
/** A reply of Claude only tells about two windows. What is known about others counts until they start over. */
export const merge = (old: Plan, reply: Plan): Plan => ({
  ...reply,
  meters: [
    ...reply.meters,
    ...old.meters.filter((m) => (!m.resets || m.resets > reply.at) && !reply.meters.some((x) => x.label === m.label)),
  ],
});
/** OpenCode's own plan and budgets. */
export function opencode(data: any, at: number): Plan | null {
  if (!data) return null;
  const meters: Meters = [];
  for (const [k, label] of [
    ['rolling', '5 hours'],
    ['weekly', 'Week'],
    ['monthly', 'Month'],
  ] as const) {
    const m = data.go?.[k];
    if (m) meters.push({ label, percent: percent(num(m.percent) || 0), resets: moment(m.resetsAt) });
  }
  for (const b of (data.budgets ?? []).slice(0, 4))
    if (num(b.limit) > 0)
      meters.push({
        label: `Budget of $${num(b.limit)}`,
        percent: percent(((num(b.spent) || 0) / num(b.limit)) * 100),
        resets: moment(b.resetsAt),
      });
  return meters.length ? { id: 'opencode', name: 'OpenCode', meters, at } : null;
}
