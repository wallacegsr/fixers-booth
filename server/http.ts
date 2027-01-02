// The front door: static page, sign-in, live updates and a fixed list of actions.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { constants, brotliCompressSync, createGzip, gzipSync } from 'node:zlib';
import { EVERY, knownZone, type Every } from './clock.ts';
import type { Config } from './config.ts';
import { LEAST } from './move.ts';
import { BRANCH, FOLDER, RISKY, type GitAction, type GitDesk } from './git.ts';
import { MOST_SENT, wrong, type Sent } from './attach.ts';
import type { Shots } from './pictures.ts';
import type { AppAction, Apps } from './preview.ts';
import { TALK } from './hermes.ts';
import {
  PLACES,
  PROMPT,
  Refused,
  type Action,
  type Archived,
  type BoardAction,
  type Command,
  type FileChange,
  type Output,
  type Lane,
  type Models,
  type Offer,
  type Place,
  type PlaceAction,
  type MoveAction,
  type SupplyAction,
  type Spent,
  type Spot,
  type Store,
  type Talk,
  type TalkText,
  type Timing,
} from './store.ts';

const HEADERS = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};
const accepts = (req: IncomingMessage): string[] => String(req.headers['accept-encoding'] ?? '').split(/\s*,\s*/);
const DAY = 86_400_000;
/** How many pages can be open at the same time. */
const TABS = 12;
/** How long a request can take to arrive. Photos over a slow line need a while, but only from someone who is signed in. */
const SLOW = 300_000;
const STRANGER = 30_000;
const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

class Bad extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const text = (v: unknown, max: number, name: string): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(400, `${name} is missing or too long.`);
  return v;
};
const target = (v: unknown): string => {
  if (typeof v !== 'string' || !/^(hermes|ses_[A-Za-z0-9]{8,64})$/.test(v)) throw new Bad(400, 'Unknown job.');
  return v;
};
const word = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || !v || v.length > max || /[\u0000-\u001f\u007f]/.test(v))
    throw new Bad(400, 'Not understood.');
  return v;
};
const model = (v: any): { provider: string; id: string; variant: string } => ({
  provider: word(v?.provider, 200),
  id: word(v?.id, 300),
  variant: v.variant ? word(v.variant, 100) : '',
});
const askID = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\w:.-]{1,120}$/.test(v)) throw new Bad(400, 'Unknown question.');
  return v;
};

const cardID = (v: unknown): string => {
  if (typeof v !== 'string' || !/^c_[a-f0-9]{16}$/.test(v)) throw new Bad(400, 'Unknown card.');
  return v;
};
const talkID = (v: unknown): string => {
  if (typeof v !== 'string' || !TALK.test(v)) throw new Bad(400, 'Unknown conversation.');
  return v;
};
/** The plan or review a job carries out. */
const origin = (v: unknown): string => {
  if (v === 'hermes') throw new Bad(400, 'Unknown job.');
  return v ? target(v) : '';
};
const lane = (v: unknown): Lane => {
  if (v !== 'todo' && v !== 'hermes' && v !== 'opencode' && v !== 'done') throw new Bad(400, 'Unknown list.');
  return v;
};
const project = (v: unknown): string => (v ? text(v, 100, 'The project') : '');
const place = (v: unknown): Place => {
  if (!PLACES.includes(v as Place)) throw new Bad(400, 'Unknown place.');
  return v as Place;
};
const maybe = (v: unknown): Place | '' => (v ? place(v) : '');
const mark = (v: unknown): string => {
  if (!v) return '';
  if (typeof v !== 'string' || !/^[a-z0-9]{1,16}$/.test(v)) throw new Bad(400, 'Unknown mark.');
  return v;
};
const YEAR = 366 * DAY;
/** When a card starts by itself. Not given is something else than null, which takes it away. */
const timing = (v: any): Timing | null | undefined => {
  if (v === undefined || v === null) return v;
  const at = Number(v.at);
  if (
    typeof v !== 'object' ||
    (v.to !== 'hermes' && v.to !== 'opencode') ||
    !EVERY.includes(v.every as Every) ||
    !Number.isSafeInteger(at) ||
    typeof v.zone !== 'string' ||
    v.zone.length > 60 ||
    !knownZone(v.zone)
  )
    throw new Bad(400, 'That is not a time to start at.');
  if (at <= Date.now()) throw new Bad(400, 'That time has already passed.');
  if (at > Date.now() + YEAR) throw new Bad(400, 'Pick a time within a year.');
  return { to: v.to, at, every: v.every, zone: v.zone };
};
const files = (v: unknown): Sent[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((f) => typeof f?.uri === 'string' && typeof f.name === 'string'))
    throw new Bad(400, 'Not understood.');
  const all = v.map(({ name, uri }): Sent => ({ name, uri }));
  const why = wrong(all);
  if (why) throw new Bad(400, why);
  return all;
};

const folder = (v: unknown): string => {
  if (typeof v !== 'string' || !FOLDER.test(v))
    throw new Bad(400, 'Give the folder a name with only letters, digits, dots, dashes and underscores.');
  return v;
};
/** The files someone picked. Which of them exist is checked against what Git lists. */
const names = (v: unknown): string[] => {
  if (
    !Array.isArray(v) ||
    !v.length ||
    v.length > 300 ||
    !v.every((x) => typeof x === 'string' && x && x.length <= 1000)
  )
    throw new Bad(400, 'Pick at least one file, and no more than 300.');
  return v;
};
const secret = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\x21-\x7e]{1,1000}$/.test(v.trim())) throw new Bad(400, 'That is not a key.');
  return v.trim();
};
/** The address of a server with models. Without a path, it gets the usual one. */
const server = (v: unknown): string => {
  const given = text(v, 500, 'The address').trim();
  const u = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(given) ? given : 'http://' + given);
  if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash)
    throw new Bad(400, 'Give an address such as http://ollama:11434.');
  return u.origin + (u.pathname.replace(/\/+$/, '') || '/v1');
};
const reads = (v: unknown, least = 2000): number => {
  const n = Number(v);
  if (Number.isInteger(n) && n > 0 && n < least)
    throw new Bad(400, `The context length has to be at least ${least} tokens.`);
  if (!Number.isInteger(n) || n < least || n > 10_000_000)
    throw new Bad(400, 'Give the context length in tokens, such as 64000.');
  return n;
};
export type Asked =
  Action | BoardAction | GitAction | AppAction | PlaceAction | SupplyAction | MoveAction | { type: 'alert-test' };
/** Turns a request body into one of the known actions, or refuses it. */
function parseAction(b: any): Asked {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Bad(400, 'Not understood.');
  switch (b.type) {
    case 'pause':
    case 'resume':
    case 'stop':
    case 'seen':
      return { type: b.type, id: target(b.id) };
    case 'archive':
    case 'unarchive':
      if (b.id === 'hermes') throw new Bad(400, 'Hermes cannot be archived.');
      return { type: b.type, id: target(b.id) };
    case 'model':
      if (b.id === 'hermes') throw new Bad(400, 'The model of Hermes is under Settings.');
      return { type: 'model', id: target(b.id), model: model(b.model) };
    case 'no-pictures':
      if (b.id === 'hermes') throw new Bad(400, 'The model of Hermes is under Settings.');
      return { type: 'no-pictures', id: target(b.id) };
    case 'stop-command':
      return { type: 'stop-command', id: target(b.id), command: askID(b.command) };
    case 'new':
      return { type: 'new', id: 'hermes' };
    case 'continue':
    case 'forget':
      return { type: b.type, id: 'hermes', talk: talkID(b.talk) };
    case 'approve':
      return { type: 'approve', id: target(b.id), ask: askID(b.ask) };
    case 'deny':
      return { type: 'deny', id: target(b.id), ask: askID(b.ask), why: b.why ? text(b.why, 2000, 'The reason') : '' };
    case 'say':
      return {
        type: 'say',
        id: target(b.id),
        text: text(b.text, PROMPT, 'The message'),
        when: b.when === 'next' ? 'next' : 'now',
        files: files(b.files),
        typed: b.typed === true,
      };
    case 'unsay':
      return { type: 'unsay', id: target(b.id), message: askID(b.message) };
    case 'card-add':
      return {
        type: 'card-add',
        text: text(b.text, PROMPT, 'The prompt'),
        repo: project(b.repo),
        to: lane(b.to),
        place: maybe(b.place),
        timing: timing(b.timing),
        files: files(b.files),
        from: origin(b.from),
        along: b.along === true,
        mark: mark(b.mark),
        typed: b.typed === true,
      };
    case 'card-edit':
      return {
        type: 'card-edit',
        card: cardID(b.card),
        text: text(b.text, PROMPT, 'The prompt'),
        repo: project(b.repo),
        place: maybe(b.place),
        timing: timing(b.timing),
        along: b.along === undefined ? undefined : b.along === true,
        typed: b.typed === true,
      };
    case 'card-move':
      return {
        type: 'card-move',
        card: cardID(b.card),
        to: lane(b.to),
        before: b.before && b.before !== 'end' ? cardID(b.before) : (b.before ?? ''),
        repo: project(b.repo),
        place: maybe(b.place),
        stop: b.stop === true,
        again: b.again === true,
        files: files(b.files),
      };
    case 'card-remove':
      return { type: 'card-remove', card: cardID(b.card) };
    case 'cards-clear':
      return { type: 'cards-clear' };
    case 'alert-test':
      return { type: 'alert-test' };
    case 'git-clone':
      return { type: 'git-clone', url: text(b.url, 500, 'The address'), repo: b.repo ? folder(b.repo) : '' };
    case 'git-new':
      return { type: 'git-new', repo: folder(b.repo) };
    case 'git-link':
      return {
        type: 'git-link',
        url: text(b.url, 500, 'The address'),
        repo: folder(b.repo),
        anyway: b.anyway === true,
      };
    case 'app-start':
      return { type: 'app-start', repo: folder(b.repo), script: word(b.script, 60) };
    case 'app-stop':
      return { type: 'app-stop', repo: folder(b.repo) };
    case 'app-open':
      if (!Number.isInteger(b.port) || b.port < 1 || b.port > 65_535) throw new Bad(400, 'That is not a port.');
      return { type: 'app-open', repo: folder(b.repo), port: b.port, path: b.path ? word(b.path, 2000) : '/' };
    case 'git-check':
      return { type: 'git-check' };
    case 'git-pull':
      return { type: 'git-pull', repo: folder(b.repo), anyway: b.anyway === true };
    case 'git-push':
      return { type: 'git-push', repo: folder(b.repo), aim: word(b.aim, 64) };
    case 'git-switch':
      if (typeof b.branch !== 'string' || !BRANCH.test(b.branch))
        throw new Bad(400, 'That is not a name a branch can have.');
      return {
        type: 'git-switch',
        repo: folder(b.repo),
        branch: b.branch,
        create: b.create === true,
        anyway: b.anyway === true,
      };
    case 'git-commit':
      return {
        type: 'git-commit',
        repo: folder(b.repo),
        message: text(b.message, 4000, 'The message'),
        files: b.files === undefined ? null : names(b.files),
        anyway: b.anyway === true,
      };
    case 'start':
      return {
        type: 'start',
        repo: text(b.repo, 100, 'The project'),
        text: text(b.text, PROMPT, 'The job'),
        place: maybe(b.place) || 'room',
        files: files(b.files),
        from: origin(b.from),
        along: b.along === true,
        typed: b.typed === true,
      };
    case 'place':
      return {
        type: 'place',
        place: b.place === 'hermes' ? b.place : place(b.place),
        model: b.model ? model(b.model) : null,
      };
    case 'move':
      return {
        type: 'move',
        url: server(b.url),
        key: b.key ? secret(b.key) : '',
        model: b.model ? word(b.model, 300) : '',
        reads: reads(b.reads, LEAST),
      };
    case 'supply':
      if (b.from === 'key') return { type: 'supply', from: 'key', provider: word(b.provider, 200), key: secret(b.key) };
      return {
        type: 'supply',
        from: b.from === 'ollama' ? 'ollama' : 'server',
        url: server(b.url),
        key: b.key ? secret(b.key) : '',
        reads: reads(b.reads),
      };
    case 'reply': {
      const answer: Record<string, string | number | boolean | string[]> = {};
      if (!b.answer || typeof b.answer !== 'object') throw new Bad(400, 'The answer is missing.');
      for (const [k, v] of Object.entries(b.answer).slice(0, 30)) {
        if (
          typeof v === 'string'
            ? v.length <= 4000
            : typeof v === 'boolean' ||
              Number.isFinite(v) ||
              (Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length <= 500))
        )
          answer[k] = v as string;
        else throw new Bad(400, 'That answer is not valid.');
      }
      return { type: 'reply', id: target(b.id), ask: askID(b.ask), answer };
    }
    default:
      throw new Bad(400, 'Not understood.');
  }
}

const PRIVATE =
  /^(?:10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe[89ab])/i;
/**
 * Where a visitor comes from, for counting wrong passwords. Behind a reverse proxy everyone seems to be the proxy, so the
 * address it adds at the end of X-Forwarded-For counts instead. That is only believed when the request itself comes from a
 * private address, as it does from a proxy. Someone on the same network could still make one up, which is why there is
 * also a limit for everyone together.
 */
export function visitor(peer: string, forwarded = ''): string {
  const tidy = (ip: string): string => ip.trim().replace(/^::ffff:(?=\d+\.)/i, '');
  const from = tidy(peer);
  const last = tidy(forwarded.split(',').at(-1) ?? '');
  const ip = PRIVATE.test(from) && isIP(last) ? last : from;
  if (isIP(ip) !== 6) return ip || '?';
  const [head = '', tail] = ip.toLowerCase().split('%')[0]!.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const all = tail === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return (
    all
      .slice(0, 4)
      .map((x) => x.replace(/^0+(?=.)/, ''))
      .join(':') + '::/64'
  ); // one home or server usually has a whole /64
}

const summary = (all: FileChange[]): object => ({
  files: all.slice(0, 300),
  total: all.length,
  added: all.reduce((n, f) => n + f.added, 0),
  removed: all.reduce((n, f) => n + f.removed, 0),
});

/** What the page can ask for besides the live updates. */
interface Desk {
  /** Of this app itself. */
  version: string;
  /** Returns the text of a message that was taken back, or the ID of a job that was started. */
  act(a: Asked, alive: () => boolean): Promise<string | void>;
  git: GitDesk;
  /** What runs in a project, and what can be started there. */
  apps(repo: string): Promise<Apps>;
  /** The pictures at a path that a job named, and one of them. "near" has the folders it named along with it. */
  pictures(id: string, path: string, near: string[]): Promise<Shots>;
  picture(path: string): Promise<string>;
  spent(days: number): Promise<Spent[]>;
  /** Asks how much of each subscription is used by now. Answers with what stood in the way, if anything. */
  plans(): Promise<string>;
  /** A page was opened. */
  watched(): void;
  /** What OpenCode has, and Hermes next to it. "trouble" says which of them did not answer. */
  models(): Promise<Models & { hermes: Models | null; trouble: string; movable: boolean }>;
  /** The providers that OpenCode can use with a key. */
  offers(): Promise<Offer[]>;
  history(id: string): Promise<void>;
  prompt(card: string): Promise<string>;
  output(id: string, ref: string): Promise<Output>;
  changes(id: string): Promise<FileChange[]>;
  patch(id: string, file: string): Promise<string>;
  files(at: Spot, query: string): Promise<string[]>;
  commands(at: Spot): Promise<Command[]>;
  archive(query: string, repo: string, after: string): Promise<{ jobs: Archived[]; next: string }>;
  archived(id: string): Promise<TalkText>;
  talks(): Promise<Talk[]>;
  talk(id: string): Promise<TalkText>;
}

export function serve(
  config: Config,
  store: Store,
  desk: Desk,
  dist = join(import.meta.dirname, '../web/dist'),
): Server {
  const secure = config.url.protocol === 'https:';
  const cookie = secure ? '__Host-booth' : 'booth';
  // Made smaller once, at the start. The page is 700 kB, and a quarter of that when compressed.
  const files = new Map<string, { bodies: Record<string, Buffer>; type: string; tag: string }>(
    (
      [
        ['/', 'index.html', 'text/html; charset=utf-8'],
        ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
        ['/style.css', 'style.css', 'text/css; charset=utf-8'],
        ...['icon', 'logo', 'hermes', 'plan', 'build', 'review'].map(
          (n) => [`/${n}.svg`, `${n}.svg`, 'image/svg+xml'] as const,
        ),
      ] as const
    ).map(([path, name, type]) => {
      const body = readFileSync(join(dist, name));
      return [
        path,
        {
          bodies: {
            '': body,
            gzip: gzipSync(body, { level: 9 }),
            br: brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }),
          },
          type,
          tag: digest(body.toString('latin1')).toString('hex').slice(0, 20),
        },
      ];
    }),
  );
  const hosts = new Set([config.url.host, `localhost:${config.port}`, `127.0.0.1:${config.port}`]);
  const origins = new Set([config.url.origin, `http://localhost:${config.port}`, `http://127.0.0.1:${config.port}`]);
  const sessions = new Map<string, { until: number; idle: number; key: Buffer; stream: Buffer }>();
  const tries = new Map<string, number[]>();
  const wanted = digest(config.password);
  const streams = new Map<ServerResponse, string>();

  /** All cookies of a name. Other pages on the same host can add one, and that must not keep you out. */
  const given = (req: IncomingMessage, name: string): string[] =>
    (req.headers.cookie ?? '')
      .split(/;\s*/)
      .filter((c) => c.startsWith(name + '='))
      .map((c) => c.slice(name.length + 1));
  const token = (req: IncomingMessage): string => {
    const all = given(req, cookie).map((raw) => digest(raw).toString('hex'));
    return all.find((k) => sessions.has(k)) ?? '';
  };
  /**
   * A browser sends its cookies to every port of a host, so anything else that runs on this machine and is opened there gets to see
   * them. That is why a cookie alone opens nothing: the page also sends a key that browsers keep apart for each port. The live
   * updates cannot carry a header, so they have a key of their own in the address, which is good for nothing else.
   */
  const signedIn = (req: IncomingMessage, stream = ''): boolean => {
    if (config.demo) return true;
    const key = token(req);
    const s = sessions.get(key);
    const now = Date.now();
    if (!s) return false;
    if (!timingSafeEqual(digest(stream || String(req.headers['x-booth-key'] ?? '')), stream ? s.stream : s.key))
      return false;
    if (now > s.until || now > s.idle) {
      sessions.delete(key);
      return false;
    }
    s.idle = now + DAY;
    return true;
  };
  /** Whether whoever sent this is still signed in later on. */
  const standing = (req: IncomingMessage): (() => boolean) => {
    const key = token(req);
    return () => {
      const s = sessions.get(key);
      return config.demo || (!!s && Date.now() < Math.min(s.until, s.idle));
    };
  };
  const baked = (name: string, value: string, age: number): string =>
    `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
  // A browser that has signed in before gets a mark. It opens nothing, but its tries are counted apart from everyone else's,
  // so strangers guessing passwords cannot keep you out. The mark is signed with the password, so changing that ends it.
  const known = cookie + '-known';
  const seal = config.demo ? randomBytes(32) : scryptSync(config.password, 'booth known browser', 32);
  const sign = (id: string): string => createHmac('sha256', seal).update(id).digest('base64url');
  const browser = (req: IncomingMessage): string => {
    for (const all of given(req, known)) {
      const [id = '', mark = ''] = all.split('.');
      if (/^[\w-]{22}$/.test(id) && timingSafeEqual(digest(mark), digest(sign(id)))) return id;
    }
    return '';
  };
  const json = (res: ServerResponse, status: number, body: unknown): void => {
    res
      .writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      .end(JSON.stringify(body));
  };
  const body = async (req: IncomingMessage, most = 100_000): Promise<any> => {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Bad(415, 'Not understood.');
    let size = 0;
    const parts: Buffer[] = [];
    for await (const c of req as AsyncIterable<Buffer>) {
      size += c.length;
      if (size <= most) parts.push(c);
      else parts.length = 0;
      // Hanging up in the middle would hide the reason, so a bit too much is read to its end and thrown away.
      if (size > most * 4) break;
    }
    if (size > most) throw new Bad(413, 'That is too long.');
    let v: unknown = null;
    try {
      v = JSON.parse(Buffer.concat(parts).toString('utf8'));
    } catch {
      /* said below */
    }
    if (!v || typeof v !== 'object') throw new Bad(400, 'Not understood.');
    return v;
  };
  // Five wrong passwords a minute from one place, and thirty from all unknown browsers together.
  const recent = (key: string): number[] => (tries.get(key) ?? []).filter((t) => Date.now() - t < 60_000);
  const wrong = (key: string): void => {
    if (tries.size > 200) for (const k of tries.keys()) if (!recent(k).length) tries.delete(k);
    tries.set(key, [...recent(key), Date.now()]);
  };

  const headers = { ...HEADERS };
  if (config.preview.url) headers['content-security-policy'] += `; frame-src ${config.preview.url.origin}`;
  const server = createServer({ connectionsCheckingInterval: 5000 }, async (req, res) => {
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    if (secure) res.setHeader('strict-transport-security', 'max-age=31536000');
    const late = setTimeout(() => req.complete || req.destroy(), STRANGER);
    req.on('close', () => clearTimeout(late));
    try {
      let url: URL;
      try {
        url = new URL(req.url ?? '/', 'http://x');
      } catch {
        throw new Bad(400, 'Not understood.');
      }
      const path = url.pathname;
      if (path === '/healthz') return void res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      if (!hosts.has(req.headers.host ?? '')) throw new Bad(421, "Open Fixer's Booth at the address in BOOTH_URL."); // stops other sites pointing their name at this server
      if (req.method === 'GET' && files.has(path)) {
        const f = files.get(path)!;
        const how = ['br', 'gzip'].find((k) => accepts(req).includes(k)) ?? '';
        const tag = `"${f.tag}${how && '-' + how}"`;
        res.setHeader('etag', tag);
        res.setHeader('cache-control', 'no-cache');
        res.setHeader('vary', 'accept-encoding');
        if (req.headers['if-none-match'] === tag) return void res.writeHead(304).end();
        const body = f.bodies[how]!;
        return void res
          .writeHead(200, {
            'content-type': f.type,
            'content-length': body.length,
            ...(how ? { 'content-encoding': how } : {}),
          })
          .end(body);
      }
      if (!path.startsWith('/api/')) throw new Bad(404, 'Not found.');
      if (
        req.method === 'POST' &&
        (!origins.has(req.headers.origin ?? '') ||
          !['same-origin', undefined].includes(req.headers['sec-fetch-site'] as string | undefined))
      )
        throw new Bad(403, 'That request came from another site.');

      if (path === '/api/me' && req.method === 'GET')
        return json(res, 200, {
          name: config.name,
          demo: config.demo,
          ...(signedIn(req) ? { in: true, version: desk.version, full: streams.size >= TABS } : { in: false }),
        });
      if (path === '/api/login' && req.method === 'POST') {
        const { password } = await body(req, 2000);
        const from = visitor(req.socket.remoteAddress ?? '', String(req.headers['x-forwarded-for'] ?? ''));
        const mine = browser(req);
        const who = mine ? 'browser ' + mine : from;
        if (recent(who).length >= 5 || (!mine && recent('*').length >= 30))
          throw new Bad(429, 'Too many tries. Wait a minute and try again.');
        if (config.demo || typeof password !== 'string' || !timingSafeEqual(digest(password), wanted)) {
          wrong(who);
          if (!mine) wrong('*');
          console.warn('Wrong password from', from);
          throw new Bad(401, 'That password is not right.');
        }
        const [value, key, stream] = [0, 0, 0].map(() => randomBytes(32).toString('base64url')) as [
          string,
          string,
          string,
        ];
        if (sessions.size > 50) sessions.delete(sessions.keys().next().value!);
        sessions.set(digest(value).toString('hex'), {
          until: Date.now() + 7 * DAY,
          idle: Date.now() + DAY,
          key: digest(key),
          stream: digest(stream),
        });
        const id = mine || randomBytes(16).toString('base64url');
        res.setHeader('set-cookie', [
          baked(cookie, value, 7 * 86_400),
          baked(known, `${id}.${sign(id)}`, 180 * 86_400),
        ]);
        return json(res, 200, { ok: true, key, stream });
      }
      const live = path === '/api/stream' ? url.searchParams.get('key') || '-' : '';
      if (!signedIn(req, live)) throw new Bad(401, 'Please sign in.');
      clearTimeout(late);
      if (path === '/api/logout' && req.method === 'POST') {
        const key = token(req);
        sessions.delete(key);
        for (const [stream, whose] of streams) if (whose === key) stream.end();
        res.setHeader('set-cookie', baked(cookie, '', 0));
        return json(res, 200, { ok: true });
      }
      if (path === '/api/here' && req.method === 'POST') {
        store.here = Date.now();
        return json(res, 200, { ok: true });
      }
      if (path === '/api/act' && req.method === 'POST') {
        store.here = Date.now();
        const text = await desk.act(parseAction(await body(req, MOST_SENT + 200_000)), standing(req));
        return json(res, 200, { ok: true, text });
      }
      if (path === '/api/lines' && req.method === 'GET') {
        const id = target(url.searchParams.get('id'));
        await desk.history(id);
        return json(res, 200, { id, lines: store.lines(id) });
      }
      if (path === '/api/card' && req.method === 'GET') {
        const id = cardID(url.searchParams.get('id'));
        return json(res, 200, { id, text: await desk.prompt(id) });
      }
      if (path === '/api/output' && req.method === 'GET') {
        const id = target(url.searchParams.get('id'));
        return json(res, 200, await desk.output(id, word(url.searchParams.get('ref'), 300)));
      }
      if (path === '/api/pictures' && req.method === 'GET') {
        const id = target(url.searchParams.get('id'));
        const near = url.searchParams.getAll('near').slice(0, 5);
        return json(
          res,
          200,
          await desk.pictures(
            id,
            word(url.searchParams.get('path'), 1000),
            near.map((n) => word(n, 1000)),
          ),
        );
      }
      if (path === '/api/picture' && req.method === 'GET')
        return json(res, 200, { src: await desk.picture(word(url.searchParams.get('path'), 2000)) });
      if (path === '/api/apps' && req.method === 'GET')
        return json(res, 200, await desk.apps(folder(url.searchParams.get('repo'))));
      if (path === '/api/changes' && req.method === 'GET') {
        const id = target(url.searchParams.get('id'));
        const file = url.searchParams.get('file');
        return json(
          res,
          200,
          file === null ? summary(await desk.changes(id)) : { patch: await desk.patch(id, word(file, 400)) },
        );
      }
      if ((path === '/api/files' || path === '/api/commands') && req.method === 'GET') {
        const id = url.searchParams.get('id');
        const at = id ? { id: target(id) } : { repo: folder(url.searchParams.get('repo')) };
        if (path === '/api/commands') return json(res, 200, { commands: await desk.commands(at) });
        return json(res, 200, { files: await desk.files(at, (url.searchParams.get('q') ?? '').slice(0, 200)) });
      }
      if (path === '/api/talks' && req.method === 'GET') return json(res, 200, { talks: await desk.talks() });
      if (path === '/api/talk' && req.method === 'GET')
        return json(res, 200, await desk.talk(talkID(url.searchParams.get('id'))));
      if (path === '/api/archive' && req.method === 'GET') {
        const given = (name: string): string => url.searchParams.get(name) ?? '';
        const repo = given('repo') && folder(given('repo'));
        const after = given('after') && word(given('after'), 4000);
        return json(res, 200, await desk.archive(given('q').slice(0, 200), repo, after));
      }
      if (path === '/api/archived' && req.method === 'GET') {
        const id = target(url.searchParams.get('id'));
        if (id === 'hermes') throw new Bad(400, 'Unknown job.');
        return json(res, 200, await desk.archived(id));
      }
      if (path === '/api/projects' && req.method === 'GET') {
        await desk.git.refresh();
        return json(res, 200, { ok: true });
      }
      if (path === '/api/project' && req.method === 'GET') {
        const repo = folder(url.searchParams.get('repo'));
        const file = url.searchParams.get('file');
        if (file !== null) return json(res, 200, { patch: await desk.git.patch(repo, word(file, 1000)) });
        const { branches, files } = await desk.git.look(repo);
        return json(res, 200, {
          branches,
          ...summary(files),
          risky: files
            .filter((f) => f.status !== 'deleted' && RISKY.test(f.file))
            .map((f) => f.file)
            .slice(0, 300),
        });
      }
      if (path === '/api/spent' && req.method === 'GET') {
        const days = Number(url.searchParams.get('days'));
        if (![1, 7, 30].includes(days)) throw new Bad(400, 'Not understood.');
        return json(res, 200, { models: await desk.spent(days) });
      }
      if (path === '/api/plans' && req.method === 'GET') return json(res, 200, { trouble: await desk.plans() });
      if (path === '/api/models' && req.method === 'GET') return json(res, 200, await desk.models());
      if (path === '/api/offers' && req.method === 'GET') return json(res, 200, { offers: await desk.offers() });
      if (path === '/api/stream' && req.method === 'GET') {
        if (streams.size >= TABS) throw new Bad(429, "Fixer's Booth is open in too many tabs.");
        streams.set(res, token(req));
        store.pages = streams.size;
        desk.watched();
        // Updates look much like the one before. Compressed in one go, a repeat costs next to nothing.
        const small = accepts(req).includes('gzip') ? createGzip({ level: 5 }) : null;
        if (small) {
          res.setHeader('content-encoding', 'gzip');
          small.on('error', () => res.destroy());
          small.pipe(res);
        }
        const write = (s: string): void => {
          if (res.writableEnded) return;
          if (res.writableLength + (small?.writableLength ?? 0) > 8_000_000) res.destroy();
          else if (small) {
            small.write(s);
            small.flush(constants.Z_SYNC_FLUSH);
          } else res.write(s);
        };
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store',
          'x-accel-buffering': 'no',
        });
        const send = (event: string, data: string): void => write(`event: ${event}\ndata: ${data}\n\n`);
        send('state', store.all());
        send('cards', store.cards);
        const off = store.subscribe(send);
        const beat = setInterval(() => {
          if (signedIn(req, live)) write(': still here\n\n');
          else res.end();
        }, 20_000);
        res.on('close', () => {
          streams.delete(res);
          store.pages = streams.size;
          off();
          clearInterval(beat);
          small?.destroy();
        });
        return;
      }
      throw new Bad(404, 'Not found.');
    } catch (e) {
      if (res.headersSent) return void res.destroy();
      if (e instanceof Bad) return json(res, e.status, { error: e.message });
      if (e instanceof Refused) return json(res, 409, { error: e.message });
      console.error('Request failed:', (e as Error).message);
      json(res, 502, { error: 'That did not go through. Check the connection to your agents and try again.' });
    }
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = SLOW;
  server.maxHeadersCount = 60;
  server.maxConnections = 1000;
  return server;
}
