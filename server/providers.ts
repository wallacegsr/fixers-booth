// Adds models to OpenCode: those of a server of your own, such as Ollama, or of a provider that you have a key for.
// A server goes into OpenCode's settings file, and everything else in that file stays as it is, comments too. A key goes
// to OpenCode's own store for them. Neither is kept or logged here.
import { isDeepStrictEqual } from 'node:util';
import { Refused, type Offer, type SupplyAction } from './store.ts';

interface Token {
  text: string;
  at: number;
}
const tokens = (text: string): Token[] =>
  [...text.matchAll(/"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[^]*?\*\/|[{}[\],:]|[^\s{}[\],:"/]+|./g)]
    .map((m) => ({ text: m[0], at: m.index }))
    .filter((t) => t.text.trim() && !/^\/[/*]/.test(t.text));
/** Reads JSON that may have comments, and commas that are not needed. */
export function parse(text: string): any {
  const all = tokens(text).map((t) => t.text);
  return JSON.parse(all.filter((t, i) => t !== ',' || !/^[\]}]$/.test(all[i + 1] ?? '')).join(' '));
}
/** Sets one value in such a text, or takes it out when it is undefined, and leaves the rest of it as it is. */
export function put(text: string, path: string[], value: unknown): string {
  const all = tokens(text);
  const deeper = (t: string): number => (t === '{' || t === '[' ? 1 : t === '}' || t === ']' ? -1 : 0);
  let from = 0; // where the value starts that we are in
  let next = text;
  for (const [level, key] of path.entries()) {
    let found = 0;
    for (let i = from + 1, deep = 0; i < all.length && deep >= 0; deep += deeper(all[i++]!.text))
      if (!deep && all[i + 1]?.text === ':' && JSON.parse(all[i]!.text) === key) found = i + 2;
    if (!found && value === undefined) return text;
    if (!found) {
      const inside = path.slice(level + 1).reduceRight((v: unknown, k) => ({ [k]: v }), value);
      const pad = '\n' + '  '.repeat(level + 1);
      const at = (all[from]?.at ?? 0) + 1;
      const more = all[from + 1]?.text === '}' ? pad.slice(0, -2) : ',';
      next = `${text.slice(0, at)}${pad}${JSON.stringify(key)}: ${JSON.stringify(inside, null, 2).replaceAll('\n', pad)}${more}${text.slice(at)}`;
      break;
    }
    from = found;
    if (level < path.length - 1) continue;
    let end = from;
    for (let deep = 0; end < all.length; end++) if (!(deep += deeper(all[end]!.text))) break;
    const after = (i: number): number => all[i]!.at + all[i]!.text.length;
    if (value !== undefined) next = text.slice(0, all[from]!.at) + JSON.stringify(value) + text.slice(after(end));
    else {
      // Without its comma, which is the one before it when nothing follows.
      const comma = all[end + 1]?.text === ',';
      const rest = text.slice(after(comma ? end + 1 : end));
      const before = all[from - 3]!.at;
      const key = all[from - 2]!.at;
      const head =
        comma || text[before] !== ',' ? text.slice(0, key) : text.slice(0, before) + text.slice(before + 1, key);
      next = (/^[ \t]*\r?\n/.test(rest) ? head.replace(/\r?\n[ \t]*$/, '') : head) + rest;
    }
  }
  const want = parse(text);
  let at = want;
  for (const k of path.slice(0, -1)) at = at[k] ??= {};
  if (value === undefined) delete at[path.at(-1)!];
  else at[path.at(-1)!] = value;
  if (!isDeepStrictEqual(parse(next), want)) throw new Error('that would change something else too');
  return next;
}

/** The first line says which file it is. Without one, OpenCode's usual place. */
const FIND = `d=\${XDG_CONFIG_HOME:-$HOME/.config}/opencode
for f in opencode.jsonc opencode.json; do [ ! -e "$d/$f" ] || { printf '%s\\n' "$d/$f"; cat -- "$d/$f"; exit; }; done
printf '%s\\n' "$d/opencode.json"`;
const NEW = '{\n  "$schema": "https://opencode.ai/config.json"\n}\n';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** How to reach OpenCode. "at" is the folder it is asked about. */
interface Reach {
  api(method: string, path: string, body?: unknown): Promise<any>;
  shell(script: string, args: string[], seconds: number): Promise<{ code: number; out: string }>;
  at: string;
}
interface Found {
  id: string;
  providerID: string;
  enabled: boolean;
  capabilities?: { tools?: boolean; input?: string[] };
  limit?: { context?: number };
}
const modelsOf = async ({ api, at }: Reach, id: string): Promise<Found[]> =>
  ((await api('GET', `/api/model?${at}`)).data as Found[]).filter((m) => m.providerID === id);

/** The providers that only need a key. */
export async function offers({ api, at }: Reach): Promise<Offer[]> {
  const { data } = await api('GET', `/api/integration?${at}`);
  return (data as any[])
    .filter((p) => p.methods.some((m: any) => m.type === 'key' && !m.form))
    .map((p) => ({ id: String(p.id), name: String(p.name).slice(0, 80), on: p.connections.length > 0 }));
}

/** The IDs come from that server, and OpenCode fills in names in braces when it reads its settings, so odd ones stay out. */
const PLAIN = /^[\w.:/@+-]+$/;
const many = (n: number, more = ''): string => `${n} ${more}model${n === 1 ? '' : 's'}`;
export async function supply(reach: Reach, a: SupplyAction): Promise<string> {
  return a.from === 'key' ? addKey(reach, a.provider, a.key) : addServer(reach, a);
}
const giveKey = ({ api, at }: Reach, id: string, key: string): Promise<void> =>
  api('POST', `/api/integration/${encodeURIComponent(id)}/connect/key?${at}`, { key, label: "Fixer's Booth" });

/** Stops when OpenCode's settings don't allow a provider. The last rule that fits counts, and those of the settings read first come last. */
async function allowed({ api, at }: Reach, id: string): Promise<void> {
  const all: any[] = await api('GET', `/api/config?${at}`).catch(() => []);
  const fits = (rule: string): boolean =>
    new RegExp(
      `^${rule
        .replace(/[^\w*?]/g, '\\$&')
        .replaceAll('*', '.*')
        .replaceAll('?', '.')}$`,
    ).test(id);
  const rules = all.toReversed().flatMap((d) => d.info?.policies ?? []);
  if (rules.findLast((p) => p.action === 'provider.use' && fits(p.resource))?.effect === 'deny')
    throw new Refused(
      `Nothing was changed, because OpenCode's settings only allow certain providers. To allow this one, add { "action": "provider.use", "resource": "${id}", "effect": "allow" } at the end of "policies" there.`,
    );
}

async function addKey(reach: Reach, id: string, key: string): Promise<string> {
  const p = (await offers(reach)).find((o) => o.id === id);
  if (!p) throw new Refused('Pick a provider from the list.');
  await allowed(reach, id);
  await giveKey(reach, id, key);
  let found = 0;
  for (let i = 0; i < 20 && !found; i++) {
    await sleep(250);
    found = (await modelsOf(reach, id)).length;
  }
  return found
    ? `OpenCode has ${many(found)} from ${p.name} now. Whether the key is right shows when you use one.`
    : `OpenCode has the key, but shows no models from ${p.name} yet.`;
}

/** OpenCode's settings file as it is, with how to change the part of one provider and how to write it. */
async function settings(
  { api, shell, at }: Reach,
  id: string,
): Promise<{
  start: string;
  change(text: string, path: string[], value: unknown): string;
  write(text: string): Promise<void>;
}> {
  const { code, out } = await shell(FIND, [], 10);
  const cut = out.indexOf('\n');
  const file = out.slice(0, cut);
  const was = out.slice(cut + 1);
  if (code || !file.startsWith('/')) throw new Refused("OpenCode's settings file could not be read.");
  return {
    start: was.trim() ? was : NEW,
    change(text, path, value) {
      try {
        return put(text, ['providers', id, ...path], value);
      } catch {
        throw new Refused(
          `Nothing was changed, because ${file} is not written the way OpenCode's settings usually are.`,
        );
      }
    },
    write: (text) =>
      api('POST', `/api/experimental/fs/write?path=${encodeURIComponent(file)}&${at}`, text).catch((e) => {
        console.error('OpenCode settings:', (e as Error).message);
        throw new Refused(`OpenCode can't change its settings file, ${file}. It may be read-only.`);
      }),
  };
}

/** What a model is when it can't see pictures. */
const TEXT_ONLY = { input: ['text'] };
export const sees = (m?: { capabilities?: { input?: string[] } }): boolean =>
  !!m?.capabilities?.input?.some((i) => i.startsWith('image'));
/**
 * Tells OpenCode that a model can't see pictures. When nobody told it what a model can do, it counts on pictures. Once it
 * knows, it leaves them out of every request by itself. "there" is the folder of the job, which can have settings of its own.
 */
export async function textOnly(reach: Reach, provider: string, id: string, there: string): Promise<void> {
  const still = async (): Promise<boolean> =>
    sees((await modelsOf({ ...reach, at: there }, provider)).find((m) => m.id === id));
  if (!(await still())) return;
  if (!PLAIN.test(provider) || !PLAIN.test(id)) throw new Refused("This model can't be changed here.");
  const { start, change, write } = await settings(reach, provider);
  await write(change(start, ['models', id, 'capabilities', 'input'], TEXT_ONLY.input));
  for (let i = 0; i < 24; i++) {
    await sleep(250);
    if (!(await still())) return;
  }
  await write(start);
  throw new Refused(
    'OpenCode did not take that up, so its settings are as they were. Give this job another model under More.',
  );
}

/** What a server says its models are, or why it doesn't. OpenCode before 2.6 can't ask this itself, and none says what went wrong. */
async function listOf(url: string, key: string): Promise<{ ids: string[]; status: number }> {
  try {
    const r = await fetch(url + '/models', {
      headers: { accept: 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return { ids: [], status: r.status };
    const said: any = await r.json().catch(() => null);
    const list = [said?.data, said?.models, said].find(Array.isArray) ?? [];
    const ids = list.map((m: any) => m?.id ?? m?.model ?? m?.name).filter((m: unknown) => typeof m === 'string');
    return { ids: ids.filter((m: string) => PLAIN.test(m)).slice(0, 200), status: r.status };
  } catch {
    return { ids: [], status: 0 }; // from here, at least: OpenCode may be somewhere else
  }
}
/** Whether OpenCode's own machine gets an answer there. Without curl, that is not known. */
const REACH = 'command -v curl >/dev/null || exit 0; curl -s -o /dev/null -m 10 -- "$1"';

async function addServer(reach: Reach, a: Extract<SupplyAction, { url: string }>): Promise<string> {
  const { api, at } = reach;
  const { host } = new URL(a.url);
  const id = a.from === 'ollama' ? 'ollama' : host.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  await allowed(reach, id);
  const { start, change, write } = await settings(reach, id);
  // A model with a setting of its own counts as there, whether the server has it or not. So what was written here the last
  // time goes first: its limit, and that it can't see pictures. Those with more in them are someone else's, and stay.
  const own = ({ limit, capabilities, ...more }: any): boolean =>
    !Object.keys(more).length &&
    !!(limit || capabilities) &&
    (!limit || isDeepStrictEqual({ ...limit, context: 0 }, { context: 0 })) &&
    (!capabilities || isDeepStrictEqual(capabilities, TEXT_ONLY));
  let text = change(start, ['settings', 'baseURL'], a.url);
  for (const [m, v] of Object.entries(parse(text).providers[id].models ?? {}))
    if (own(v)) text = change(text, ['models', m], undefined);
  if (a.from === 'server') {
    text = change(text, ['name'], host);
    text = change(text, ['package'], '@opencode/ai/providers/openai-compatible'); // without it, models are listed but do not run
    text = change(text, ['discovery'], { format: 'openai' });
  }
  const place = `/api/integration/${encodeURIComponent(id)}?${at}`;
  const keys = async (): Promise<string[]> =>
    ((await api('GET', place).catch(() => null))?.data?.connections ?? []).flatMap((c: any) => c.id ?? []);
  const had = await keys();
  const list = a.from === 'server' ? await listOf(a.url, a.key) : { ids: [], status: 0 };
  const refused = list.status === 401 || list.status === 403;
  if (refused && a.key) throw new Refused(`${host} refused that key, so nothing was changed.`);
  if (refused && !had.length) throw new Refused(`${host} needs a key, so nothing was changed.`);
  // OpenCode reads its settings again by itself, and then asks the server for its models. What it had from an earlier
  // address goes away a moment later, so they have to be there a few times in a row.
  let found: Found[] = [];
  let given = !a.key;
  const look = async (tries: number): Promise<void> => {
    await write(text);
    for (let i = 0, same = 0; i < tries && same < 3; i++) {
      await sleep(250);
      const now = (await api('GET', `/api/provider/${encodeURIComponent(id)}?${at}`).catch(() => null))?.data;
      // Its key can only be given once OpenCode knows the server.
      if (!given && (await api('GET', place).catch(() => null))?.data)
        given = await giveKey(reach, id, a.key).then(
          () => true,
          () => false,
        );
      found = given && now?.settings?.baseURL === a.url ? await modelsOf(reach, id) : [];
      same = found.length ? same + 1 : 0;
    }
  };
  await look(list.ids.length ? 24 : 40);
  const listed = found.length > 0;
  const near = listed || !list.ids.length || !(await reach.shell(REACH, [a.url + '/models'], 15)).code;
  if (!listed && list.ids.length && near) {
    for (const m of list.ids) text = change(text, ['models', m, 'limit', 'context'], a.reads);
    await look(40);
  }
  if (!found.length) {
    await write(start);
    for (const k of await keys())
      if (!had.includes(k)) await api('DELETE', `/api/credential/${encodeURIComponent(k)}?${at}`).catch(() => {});
    const why = list.ids.length
      ? near
        ? `${host} has models, but OpenCode did not take them up`
        : `${host} has models, but OpenCode can't reach it`
      : refused
        ? `${host} needs its key again`
        : list.status >= 400
          ? `${host} answered ${list.status} when asked for its models`
          : list.status
            ? `${host} answered, but not with a list of models`
            : `OpenCode found no models at ${host}`;
    throw new Refused(
      `${why}, so nothing was changed.${list.status ? '' : ' Use the address as OpenCode sees it: in a container, "localhost" is the container itself.'}`,
    );
  }
  // OpenCode only knows what a model could read at once. What the server allows is often less, and it does not say so.
  const fits = (m: Found): boolean => (m.limit?.context ?? Infinity) <= a.reads;
  const large = found.filter((m) => PLAIN.test(m.id) && !fits(m)).map((m) => m.id);
  for (const m of large) text = change(text, ['models', m, 'limit', 'context'], a.reads);
  if (large.length) await write(text);
  for (let i = 0; i < 20 && large.length; i++) {
    await sleep(250);
    if ((await modelsOf(reach, id)).filter((m) => large.includes(m.id) && fits(m)).length === large.length) break;
  }
  const more = listed
    ? ''
    : ' It will not notice other models there by itself, so add the server again when they change.';
  const useful = found.filter((m) => m.enabled && m.capabilities?.tools);
  return useful.length
    ? `OpenCode has ${many(useful.length)} from ${host} now: ${useful
        .slice(0, 6)
        .map((m) => m.id)
        .join(', ')}${useful.length > 6 ? ' and more' : ''}.${more}`
    : `OpenCode found ${many(found.length)} at ${host}, but none that can use tools, which its jobs need.`;
}
