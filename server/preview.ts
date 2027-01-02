// Shows an app that runs in the OpenCode container, such as the dev server of a project. What such an app does is up to whoever
// wrote it, often an agent. So it never gets the address of Fixer's Booth, where it could press every button: it has an address of its own
// (BOOTH_PREVIEW_URL), which opens only with a ticket from someone who is signed in, and leads to nothing but that one app.
import { createHash, randomBytes } from 'node:crypto';
import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { connect, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { FOLDER, type Run } from './git.ts';
import { Refused, clean, printed } from './store.ts';

/** Something in a project that listens for visitors. */
interface App {
  port: number;
  name: string;
}
export interface Apps {
  apps: App[];
  /** What the project itself says can be started. */
  scripts: { name: string; command: string; does: string }[];
  /** What was started from here last, and what it printed. */
  mine: { name: string; running: boolean; out: string } | null;
}
export type AppAction =
  | { type: 'app-start'; repo: string; script: string }
  | { type: 'app-stop'; repo: string }
  /** Returns the address to open. "path" is the page in the app. */
  | { type: 'app-open'; repo: string; port: number; path: string };
/** A command that goes on by itself in the OpenCode container. */
export interface Task {
  id: string;
  running: boolean;
  mark: Record<string, unknown>;
}
export interface Tasks {
  run: Run;
  start(script: string, args: string[], seconds: number, mark: Record<string, unknown>): Promise<string>;
  list(): Promise<Task[]>;
  look(id: string): Promise<{ running: boolean; out: string } | null>;
  end(id: string): Promise<void>;
}

/** Scripts that usually start something you can look at, in the order they are offered. */
const SCRIPTS = /^(?:dev|start|serve|preview|storybook|develop|docs)(?::[\w:.-]{1,40})?$/;
const HOURS = 8;
/**
 * What a project can start, and what of it listens. Linux says so in /proc. On a Mac, which has no such thing, lsof does. Only what
 * was started in the folder of the project counts, so OpenCode itself and other services cannot be opened this way.
 */
export const FIND = `unset CDPATH; cd -- "$1" 2>/dev/null || exit 4
here=$(pwd -P); printf '%s\\0' "$here"
[ -f package.json ] && head -c 300000 package.json | tr -d '\\0'; printf '\\0'
for f in pnpm-lock.yaml yarn.lock bun.lock bun.lockb; do [ -f "$f" ] && echo "$f"; done; printf '\\0'
if [ -r "$2/net/tcp" ]; then
for p in "$2"/[0-9]*; do
d=$(readlink "$p/cwd" 2>/dev/null) || continue
case $d/ in "$here"/*) ;; *) continue;; esac
s=$(ls -l "$p/fd" 2>/dev/null | sed -n 's/.*socket:\\[\\([0-9]*\\)\\].*/\\1/p' | tr '\\n' ' ')
[ "$s" ] && printf '%s|%s\\n' "$s" "$(head -c 2000 "$p/cmdline" 2>/dev/null | tr '\\0\\n' '  ')"
done
printf '\\0'; cat "$2/net/tcp" "$2/net/tcp6" 2>/dev/null
else
l=$(lsof -nP -a -u "$(id -u)" -iTCP -sTCP:LISTEN -Fcn 2>/dev/null); printf '%s\\0' "$l"
p=$(printf '%s\\n' "$l" | sed -n 's/^p//p' | paste -s -d , -); [ "$p" ] && lsof -a -p "$p" -d cwd -Fn 2>/dev/null
fi; true`;
const NOT_APPS = /^(?:opencode|claude|codex|booth-relay)/;
/** The part of a command that says most: "node /x/node_modules/.bin/vite --port 1" is vite. */
function nameOf(command: string): string {
  const [first = '', ...rest] = command.trim().split(/\s+/);
  const base = (s: string): string => (s.split('/').at(-1) ?? '').replace(/\.(?:[cm]?js|ts|py)$/, '');
  const second = rest.find((w) => !w.startsWith('-'));
  const plain = /^(?:node|bun|deno|python[\d.]*|ruby|php|npm|npx|sh|bash)$/.test(base(first));
  const name = plain && rest[0] === '-m' ? (rest[1] ?? '') : plain && second ? base(second) : base(first);
  return clean(name, 40) || 'app';
}
/** Reads what FIND printed. */
export function found(out: string): Apps & { here: string } {
  const [here = '', json = '', locks = '', one = '', two = ''] = out.split('\0');
  let listed: Record<string, unknown> = {};
  try {
    listed = JSON.parse(json || '{}').scripts ?? {};
  } catch {
    /* then there is nothing to offer */
  }
  const tool = /pnpm/.test(locks) ? 'pnpm' : /yarn/.test(locks) ? 'yarn' : /bun/.test(locks) ? 'bun' : 'npm';
  const order = (n: string): number => ['dev', 'start', 'serve', 'preview'].indexOf(n.split(':')[0]!) + 1 || 9;
  const scripts = Object.entries(listed)
    .filter(([name, does]) => SCRIPTS.test(name) && typeof does === 'string')
    .map(([name, does]) => ({ name, command: `${tool} run ${name}`, does: clean(does, 200) }))
    .sort((a, b) => order(a.name) - order(b.name) || a.name.length - b.name.length)
    .slice(0, 8);
  const apps = new Map<number, string>();
  if (/^\s*sl\s/m.test(two)) {
    // Listening is state 0A. The address and the port are in hexadecimal, and the tenth column is the socket.
    const ports = new Map<string, number>();
    for (const l of two.split('\n')) {
      const c = l.trim().split(/\s+/);
      if (c[3] === '0A' && c[9]) ports.set(c[9], parseInt(c[1]!.split(':').at(-1)!, 16));
    }
    for (const l of one.split('\n')) {
      const at = l.indexOf('|');
      for (const s of l.slice(0, Math.max(0, at)).split(' ')) {
        const port = ports.get(s);
        if (port) apps.set(port, nameOf(l.slice(at + 1)));
      }
    }
  } else {
    const folder = new Map<string, string>();
    let id = '';
    for (const l of two.split('\n'))
      if (l[0] === 'p') id = l.slice(1);
      else if (l[0] === 'n') folder.set(id, l.slice(1));
    let name = '';
    for (const l of one.split('\n'))
      if (l[0] === 'p') id = l.slice(1);
      else if (l[0] === 'c') name = l.slice(1);
      else if (l[0] === 'n' && `${folder.get(id) ?? ''}/`.startsWith(`${here}/`))
        apps.set(Number(l.slice(l.lastIndexOf(':') + 1)), nameOf(name));
  }
  return {
    here,
    scripts,
    mine: null,
    apps: [...apps]
      .filter(([port, name]) => port > 0 && port < 65_536 && !NOT_APPS.test(name))
      .map(([port, name]) => ({ port, name }))
      .sort((a, b) => a.port - b.port)
      .slice(0, 20),
  };
}

/**
 * Most dev servers only listen inside their own container. This one passes on what comes in to a port there, and only for whoever
 * has the key: a line with the key and the port goes first, and "ok" comes back. It ends by itself after ten minutes without a visitor.
 * It tries each address of the container. The name "localhost" is not enough: Vite then listens on ::1, while Node, when it connects, only
 * asks for 127.0.0.1 if the container has no IPv6 to the outside.
 */
const RELAY = `const n=require("net"),c=require("crypto"),[,key,bind]=process.argv;process.title="booth-relay";
const h=x=>c.createHash("sha256").update(x).digest();let open=0,t;
const where=()=>["127.0.0.1","::1",...Object.values(require("os").networkInterfaces()).flat().filter(x=>!x.internal&&!x.scopeid).map(x=>x.address)];
const rest=()=>{clearTimeout(t);if(!open)t=setTimeout(()=>process.exit(),6e5)};
const v=n.createServer(s=>{open++;clearTimeout(t);let b=Buffer.alloc(0),o;
s.on("error",()=>s.destroy());s.on("close",()=>{open--;rest();o&&o.destroy()});s.setTimeout(1e4,()=>s.destroy());
s.on("data",function f(d){b=Buffer.concat([b,d]);const i=b.indexOf(10);if(i<0){if(b.length>200)s.destroy();return}
s.off("data",f);s.pause();const m=/^(\\S+) (\\d{1,5})$/.exec(b.subarray(0,i).toString("latin1"));
if(!m||!c.timingSafeEqual(h(m[1]),h(key)))return s.destroy();
s.setTimeout(0);const r=b.subarray(i+1),at=where();const go=k=>{let up=0;o=n.connect({port:+m[2],host:at[k]},()=>{up=1;
s.write("ok\\n");if(r.length)o.write(r);s.pipe(o);o.pipe(s)});
o.on("error",()=>up&&s.destroy());o.on("close",()=>up?s.end():at[k+1]&&!s.destroyed?go(k+1):s.destroy())};go(0)})});
v.listen(0,bind||undefined,()=>{console.log("port "+v.address().port);rest()});`;

const MINUTE = 60_000;
const secret = (): string => randomBytes(32).toString('base64url');
const hash = (s: string): string => createHash('sha256').update(s).digest('hex');
interface Visit {
  port: number;
  until: number;
  alive: () => boolean;
}
interface Relay {
  id: string;
  port: number;
  key: string;
}

interface PreviewConfig {
  /** Where the browser opens apps. */
  url: URL;
  port: number;
  /** The address of Fixer's Booth, the only page that may show an app inside it. */
  booth: string;
  workspace: string;
  /** Where OpenCode is, seen from here. */
  opencode: string;
}

export class Preview {
  #config: PreviewConfig;
  #tasks: Tasks;
  #relay: Promise<Relay> | null = null;
  #started = new Map<string, { id: string; name: string }>();
  #starting = new Set<string>();
  #tickets = new Map<string, Visit & { path: string }>();
  #visits = new Map<string, Visit>();
  /** Cookies that apps have set. */
  #baked = new Set<string>();
  #host: string;
  constructor(config: PreviewConfig, tasks: Tasks) {
    this.#config = config;
    this.#tasks = tasks;
    this.#host = new URL(config.opencode).hostname.replace(/^\[|\]$/g, '');
  }

  // ------------------------------------------------------------ finding, starting and stopping
  #folder(repo: string): string {
    if (!FOLDER.test(repo)) throw new Refused('Pick a project from the list.');
    return `${this.#config.workspace}/${repo}`;
  }
  async #mine(repo: string): Promise<{ id: string; name: string } | null> {
    const known = this.#started.get(repo);
    if (known) return known;
    // After a restart it is still running, and says itself what it is.
    const t = (await this.#tasks.list()).find((x) => (x.mark.booth as any)?.app === repo && x.running);
    if (!t) return null;
    const it = { id: t.id, name: clean((t.mark.booth as any).script, 60) };
    this.#started.set(repo, it);
    return it;
  }
  async look(repo: string): Promise<Apps> {
    const { code, out } = await this.#tasks.run(FIND, [this.#folder(repo), '/proc'], 20);
    if (code !== 0) throw new Refused('That project is no longer there.');
    const { apps, scripts } = found(out);
    const own = Number(new URL(this.#config.opencode).port);
    const mine = await this.#mine(repo);
    const now = mine && (await this.#tasks.look(mine.id));
    if (mine && !now) this.#started.delete(repo);
    return {
      apps: apps.filter((a) => a.port !== own),
      scripts,
      mine: mine && now ? { name: mine.name, running: now.running, out: printed(now.out, 500, 3000) } : null,
    };
  }
  /** "alive" says whether whoever asks is still signed in. */
  async act(a: AppAction, alive: () => boolean): Promise<string | void> {
    if (a.type === 'app-open') return this.#open(a.repo, a.port, a.path, alive);
    if (this.#starting.has(a.repo)) throw new Refused('One moment, that is still being done.');
    this.#starting.add(a.repo);
    try {
      const mine = await this.#mine(a.repo);
      if (a.type === 'app-start') {
        if (mine && (await this.#tasks.look(mine.id))?.running) throw new Refused('It is running already.');
        const dir = this.#folder(a.repo);
        const { out } = await this.#tasks.run(FIND, [dir, '/proc'], 20);
        const s = found(out).scripts.find((x) => x.name === a.script);
        if (!s) throw new Refused('The project no longer has that script.');
        if (mine) await this.#tasks.end(mine.id);
        const [tool = 'npm'] = s.command.split(' ');
        const id = await this.#tasks.start(
          'cd -- "$1" && export BROWSER=none && exec "$2" run "$3"',
          [dir, tool, s.name],
          HOURS * 3600,
          { booth: { app: a.repo, script: s.command } },
        );
        this.#started.set(a.repo, { id, name: s.command });
      } else {
        if (mine) await this.#tasks.end(mine.id);
        this.#started.delete(a.repo);
      }
    } finally {
      this.#starting.delete(a.repo);
    }
  }
  async #open(repo: string, port: number, path: string, alive: () => boolean): Promise<string> {
    const { url } = this.#config;
    if (!(await this.look(repo)).apps.some((a) => a.port === port))
      throw new Refused(`Nothing in ${repo} listens on port ${port} right now.`);
    (await this.#connect(port)).destroy(); // says what is wrong here, not in the empty page of a browser
    const to = new URL(path || '/', url);
    if (to.origin !== url.origin || to.pathname.startsWith('//'))
      throw new Refused('Type only the part of the address after the server, such as /dev/.');
    const now = Date.now();
    for (const [k, t] of this.#tickets) if (t.until < now) this.#tickets.delete(k);
    const ticket = secret();
    this.#tickets.set(hash(ticket), {
      port,
      alive,
      until: now + MINUTE,
      path: to.pathname + to.search + to.hash,
    });
    return `${url.origin}/__booth?ticket=${ticket}`;
  }

  // ------------------------------------------------------------ the way into the container
  async #relayed(): Promise<Relay> {
    const key = secret();
    const local = ['localhost', '127.0.0.1', '::1'].includes(this.#host);
    const id = await this.#tasks.start(
      'command -v node >/dev/null || { echo "no node"; exit 1; }; exec node -e "$1" -- "$2" "$3"',
      [RELAY, key, local ? '127.0.0.1' : ''],
      HOURS * 3600,
      { booth: { relay: true } },
    );
    for (let i = 0; i < 60; i++) {
      const now = await this.#tasks.look(id);
      const port = Number(now?.out.match(/^port (\d+)$/m)?.[1]);
      if (port) return { id, port, key };
      if (!now?.running) {
        if (now) void this.#tasks.end(id).catch(() => {});
        throw new Refused(
          now?.out.includes('no node')
            ? 'This needs Node in the OpenCode container, and there is none.'
            : 'The way into the OpenCode container could not be opened.',
        );
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    void this.#tasks.end(id).catch(() => {});
    throw new Refused('The OpenCode container took too long to answer.');
  }
  /** A line to a port in the container. */
  async #connect(port: number, again = true): Promise<Socket> {
    const mine = (this.#relay ??= this.#relayed());
    const forget = (): void => {
      if (this.#relay === mine) this.#relay = null;
    };
    const relay = await mine.catch((e) => {
      forget();
      throw e;
    });
    const got = await new Promise<Socket | 'gone' | 'closed'>((done) => {
      const s = connect({ port: relay.port, host: this.#host });
      let up = false;
      let buffer = Buffer.alloc(0);
      const end = (): void => {
        clearTimeout(timer);
        s.destroy();
        done(up ? 'closed' : 'gone');
      };
      const timer = setTimeout(end, 5000);
      s.on('error', end);
      s.on('close', end);
      s.once('connect', () => {
        up = true;
        s.setNoDelay(true);
        s.write(`${relay.key} ${port}\n`);
      });
      s.on('data', function first(d: Buffer) {
        buffer = Buffer.concat([buffer, d]);
        if (buffer.length < 3) return;
        if (buffer.subarray(0, 3).toString('latin1') !== 'ok\n') return end();
        clearTimeout(timer);
        s.off('data', first);
        s.off('error', end);
        s.off('close', end);
        s.on('error', () => s.destroy());
        if (buffer.length > 3) s.unshift(buffer.subarray(3));
        done(s);
        return undefined;
      });
    });
    if (typeof got === 'object') return got;
    // Something else can have taken its port, and then nothing gets through until there is a new one.
    if (got === 'closed' && (!again || (await this.#tasks.look(relay.id))?.running))
      throw new Refused(`The app on port ${port} does not answer.`);
    // It ended by itself, or OpenCode was started anew. A new one is made once.
    forget();
    if (again) return this.#connect(port, false);
    throw new Refused(
      "Fixer's Booth cannot reach the OpenCode container for this. Both have to be on the same Docker network, and OPENCODE_URL has to have the name of its service.",
    );
  }

  // ------------------------------------------------------------ the address for apps
  #cookie(): string {
    return this.#config.url.protocol === 'https:' ? '__Host-booth-preview' : 'booth-preview';
  }
  /** An app can add a cookie of the same name, so all of them are looked at. */
  #visitKey(req: IncomingMessage): string {
    const name = this.#cookie() + '=';
    const all = (req.headers.cookie ?? '').split(/;\s*/).filter((c) => c.startsWith(name));
    return all.map((c) => hash(c.slice(name.length))).find((k) => this.#visits.has(k)) ?? '';
  }
  #visit(req: IncomingMessage): Visit | null {
    const key = this.#visitKey(req);
    const v = this.#visits.get(key);
    if (v && v.until > Date.now() && v.alive()) return v;
    if (v) this.#visits.delete(key);
    return null;
  }
  /** Signing out also ends what is still open. */
  #guard(v: Visit, line: ServerResponse | Duplex): void {
    const beat = setInterval(() => v.alive() || line.destroy(), 5000).unref();
    line.on('close', () => clearInterval(beat));
  }
  /**
   * What the app gets to see of a request: itself as the address, because many only answer to that, and no cookies but those it
   * has set. A browser also sends the ones of other services on the same domain, such as a sign-in for all of them.
   */
  #forApp(headers: IncomingHttpHeaders, port: number): Record<string, string | string[]> {
    const out: Record<string, string | string[]> = {};
    const own = this.#config.url.origin;
    const app = `http://localhost:${port}`;
    for (const [k, v] of Object.entries(headers)) {
      if (v === undefined || HOP.has(k) || /^(?:x-forwarded-|x-real-ip$|forwarded$|x-booth-)/.test(k)) continue;
      if (k === 'cookie') {
        const rest = String(v)
          .split(/;\s*/)
          .filter((c) => this.#baked.has(pair(c)));
        if (rest.length) out.cookie = rest.join('; ');
      } else if (k === 'origin') out.origin = v === own ? app : (v as string);
      else if (k === 'referer')
        out.referer = String(v).startsWith(own + '/') ? app + String(v).slice(own.length) : (v as string);
      else out[k] = v;
    }
    out.host = `localhost:${port}`;
    return out;
  }
  /** Remembers what an app sets, and leaves out what would pass for a cookie of Fixer's Booth. */
  #bake(cookies: string[]): string[] {
    const theirs = cookies.filter((c) => !OURS.test(c));
    for (const c of theirs) {
      this.#baked.delete(pair(c)); // so the ones in use stay the longest
      this.#baked.add(pair(c));
      if (this.#baked.size > 1000) this.#baked.delete(this.#baked.values().next().value!);
    }
    return theirs.map((c) => c.replace(/;\s*domain=[^;]*/gi, ''));
  }
  serve(): Server {
    const own = this.#config.url;
    const secure = own.protocol === 'https:';
    const hosts = new Set([own.host, `localhost:${this.#config.port}`, `127.0.0.1:${this.#config.port}`]);
    const frame = `frame-ancestors ${this.#config.booth}`;
    const server = createServer({ connectionsCheckingInterval: 5000 }, async (req, res) => {
      const say = (status: number, title: string, text: string): void => {
        if (res.headersSent) return void res.destroy();
        res
          .writeHead(status, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-security-policy': `default-src 'none'; ${frame}`,
            'x-content-type-options': 'nosniff',
          })
          .end(
            `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>${escape(title)}</title><h1>${escape(title)}</h1><p>${escape(text)}</p>`,
          );
      };
      try {
        if (!hosts.has(req.headers.host ?? '')) return say(421, 'Wrong address', 'Open this at BOOTH_PREVIEW_URL.');
        let at: URL;
        try {
          at = new URL(req.url ?? '/', own);
        } catch {
          return say(400, 'Not understood', 'That is not an address.');
        }
        if (at.pathname === '/__booth') {
          const key = hash(at.searchParams.get('ticket') ?? '');
          const t = this.#tickets.get(key);
          this.#tickets.delete(key);
          if (!t || t.until < Date.now() || !t.alive()) return say(401, 'This link is no longer good', AGAIN);
          if (this.#visits.size > 20) this.#visits.delete(this.#visits.keys().next().value!);
          this.#visits.delete(this.#visitKey(req)); // the one this browser had
          const value = secret();
          this.#visits.set(hash(value), { port: t.port, alive: t.alive, until: Date.now() + HOURS * 60 * MINUTE });
          return void res
            .writeHead(303, {
              location: t.path,
              'cache-control': 'no-store',
              'referrer-policy': 'no-referrer',
              'set-cookie': `${this.#cookie()}=${value}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
            })
            .end();
        }
        const v = this.#visit(req);
        if (!v) return say(401, "Open this from Fixer's Booth", AGAIN);
        // It would stay in the browser and answer for the next app at this address too.
        if (req.headers['service-worker'] === 'script') return say(403, 'Not here', 'Service workers are left out.');
        const socket = await this.#connect(v.port);
        if (res.destroyed) return void socket.destroy(); // whoever asked has left meanwhile
        const headers = this.#forApp(req.headers, v.port);
        if (req.headers['transfer-encoding']) headers['transfer-encoding'] = 'chunked';
        const to = request({
          method: req.method,
          path: at.pathname + at.search,
          headers,
          createConnection: () => socket, // an "agent" here would make a line of its own instead
        });
        let answered = false;
        const none = (): void => {
          if (answered) return; // before it had read everything, and then it closed the line
          socket.destroy();
          say(502, 'The app does not answer', 'It may have stopped, or still be starting.');
        };
        to.on('error', none);
        to.on('upgrade', none);
        const answer = (r: IncomingMessage): void => {
          const headers: Record<string, string | string[]> = {};
          for (const [k, x] of Object.entries(r.headers))
            if (x !== undefined && !HOP.has(k) && !NOT_BACK.has(k)) headers[k] = x;
          if (typeof headers.location === 'string')
            headers.location =
              headers.location.replace(HERE, (all, port) => (port === String(v.port) ? '' : all)) || '/';
          if (r.headers['set-cookie']) headers['set-cookie'] = this.#bake(r.headers['set-cookie']);
          // The next app at this address could otherwise show up with files of this one.
          headers['cache-control'] = 'no-store';
          // Its own rules stay, except for who may show it.
          const rules = [headers['content-security-policy'] ?? []]
            .flat()
            .map((c) => c.replace(/frame-ancestors[^;,]*;?/gi, ''));
          headers['content-security-policy'] = [...rules, frame].filter((c) => c.trim()).join(', ');
          res.writeHead(r.statusCode!, headers);
          res.flushHeaders(); // news can take a while to come
          answered = true;
          r.pipe(res);
          r.on('error', () => res.destroy());
        };
        to.on('response', (r) => {
          // An app can answer with anything, also with what Node refuses to pass on. That must not end more than this one answer.
          try {
            answer(r);
          } catch {
            none();
          }
        });
        res.on('close', () => to.destroy());
        this.#guard(v, res);
        req.on('error', () => to.destroy());
        req.pipe(to);
      } catch (e) {
        if (!(e instanceof Refused)) console.error('Preview:', (e as Error).message);
        say(502, 'The app cannot be shown', e instanceof Refused ? e.message : 'Try again in a moment.');
      }
    });
    // Live reload and the like: a line that stays open both ways.
    server.on('upgrade', async (req: IncomingMessage, client: Duplex, head: Buffer) => {
      client.on('error', () => client.destroy());
      const no = (status: string): void =>
        void client.end(`HTTP/1.1 ${status}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
      const known = hosts.has(req.headers.host ?? '') && req.headers.origin === own.origin;
      const v = known && req.headers.upgrade?.toLowerCase() === 'websocket' ? this.#visit(req) : null;
      if (!v || !/^\/(?!\/)[^\s]*$/.test(req.url ?? '')) return no('401 Unauthorized');
      try {
        const socket = await this.#connect(v.port);
        if (client.destroyed) return void socket.destroy();
        client.on('close', () => socket.destroy());
        this.#guard(v, client);
        const to = request({
          path: req.url,
          headers: { ...this.#forApp(req.headers, v.port), connection: 'Upgrade', upgrade: 'websocket' },
          createConnection: () => socket,
        });
        // Only when the app agrees does it become a line to the app. Otherwise a proxy in front could go on using this one for
        // the requests of others, and those would then get there unchecked.
        to.on('upgrade', (r, app, first) => {
          const agreed = Object.entries(r.headers).filter(([k]) => k.startsWith('sec-websocket-'));
          client.write(
            `HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: websocket\r\n${agreed.map(([k, x]) => `${k}: ${x}\r\n`).join('')}\r\n`,
          );
          if (first.length) client.write(first);
          if (head.length) app.write(head);
          app.on('error', () => app.destroy());
          app.on('close', () => client.destroy());
          app.pipe(client);
          client.pipe(app);
        });
        const none = (): void => {
          socket.destroy();
          no('502 Bad Gateway');
        };
        to.on('response', none);
        to.on('error', none);
        to.end();
      } catch {
        client.destroy();
      }
    });
    server.headersTimeout = 10_000;
    server.maxHeadersCount = 100;
    server.maxConnections = 500;
    return server;
  }
  /** Closes the way in. An app that was started from here goes on, and is found again later. */
  async close(): Promise<void> {
    const r = await this.#relay?.catch(() => null);
    this.#relay = null;
    if (r) await this.#tasks.end(r.id).catch(() => {});
  }
}
const AGAIN =
  "Press Preview in Fixer's Booth again. If this keeps coming back inside the page, your browser holds back the sign-in for this address: open it in a new tab, or give both addresses the same domain.";
/** Meant for one connection only, not for passing on. */
const HOP = new Set([
  ...['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection'],
  ...['te', 'trailer', 'transfer-encoding', 'upgrade'],
]);
/** Would keep the page from showing it, or say something about the whole server. */
const NOT_BACK = new Set(['x-frame-options', 'strict-transport-security', 'alt-svc', 'clear-site-data']);
/** How an app that runs here calls itself when it sends someone on, with the port it says. */
const HERE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d+)(?=[/?#]|$)/;
/** Cookies of Fixer's Booth. A browser sends those to every port of a host. */
const OURS = /^[\s=]*(?:__Host-|__Secure-)?booth\b/i;
/** The name and value of a cookie, the way a browser sends them back. */
const pair = (c: string): string => {
  const [name = '', ...value] = c.split(';')[0]!.split('=');
  return `${name.trim()}=${value.join('=').trim()}`;
};
const escape = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
