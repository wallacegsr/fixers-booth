// The front door: static page, sign-in, live updates and a fixed list of actions.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Config } from './config.ts';
import { Refused, type Action, type BoardAction, type Lane, type Store } from './store.ts';

const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};
const DAY = 86_400_000; const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

class Bad extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }
const text = (v: unknown, max: number, name: string): string => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Bad(400, `${name} is missing or too long.`); return v; };
const target = (v: unknown): string => { if (typeof v !== 'string' || !/^(hermes|ses_[A-Za-z0-9]{8,64})$/.test(v)) throw new Bad(400, 'Unknown job.'); return v; };
const askID = (v: unknown): string => { if (typeof v !== 'string' || !/^[\w:.-]{1,120}$/.test(v)) throw new Bad(400, 'Unknown question.'); return v; };

const cardID = (v: unknown): string => { if (typeof v !== 'string' || !/^c_[a-f0-9]{16}$/.test(v)) throw new Bad(400, 'Unknown card.'); return v; };
const lane = (v: unknown): Lane => { if (v !== 'todo' && v !== 'hermes' && v !== 'opencode' && v !== 'done') throw new Bad(400, 'Unknown list.'); return v; };
const project = (v: unknown): string => (v ? text(v, 100, 'The project') : '');

/** Turns a request body into one of the known actions, or refuses it. */
export function parseAction(b: any): Action | BoardAction {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Bad(400, 'Not understood.');
  switch (b.type) {
    case 'pause': case 'resume': case 'stop': case 'seen': return { type: b.type, id: target(b.id) };
    case 'approve': return { type: 'approve', id: target(b.id), ask: askID(b.ask) };
    case 'deny': return { type: 'deny', id: target(b.id), ask: askID(b.ask), why: b.why ? text(b.why, 2000, 'The reason') : '' };
    case 'say': return { type: 'say', id: target(b.id), text: text(b.text, 12_000, 'The message'), when: b.when === 'next' ? 'next' : 'now' };
    case 'card-add': return { type: 'card-add', text: text(b.text, 12_000, 'The prompt'), repo: project(b.repo), to: lane(b.to) };
    case 'card-edit': return { type: 'card-edit', card: cardID(b.card), text: text(b.text, 12_000, 'The prompt'), repo: project(b.repo) };
    case 'card-move': return { type: 'card-move', card: cardID(b.card), to: lane(b.to), before: b.before && b.before !== 'end' ? cardID(b.before) : b.before ?? '', repo: project(b.repo), stop: b.stop === true, again: b.again === true };
    case 'card-remove': return { type: 'card-remove', card: cardID(b.card) };
    case 'cards-clear': return { type: 'cards-clear' };
    case 'start': return { type: 'start', repo: text(b.repo, 100, 'The project'), text: text(b.text, 12_000, 'The job') };
    case 'reply': {
      const answer: Record<string, string | number | boolean | string[]> = {}; if (!b.answer || typeof b.answer !== 'object') throw new Bad(400, 'The answer is missing.');
      for (const [k, v] of Object.entries(b.answer).slice(0, 30)) { if (typeof v === 'string' ? v.length <= 4000 : typeof v === 'boolean' || Number.isFinite(v) || (Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length <= 500))) answer[k] = v as string; else throw new Bad(400, 'That answer is not valid.'); }
      return { type: 'reply', id: target(b.id), ask: askID(b.ask), answer };
    }
    default: throw new Bad(400, 'Not understood.');
  }
}

export function serve(config: Config, store: Store, act: (a: Action | BoardAction) => Promise<void>, history: (id: string) => Promise<void>, prompt: (card: string) => Promise<string>, dist = join(import.meta.dirname, '../web/dist')): Server {
  const secure = config.url.protocol === 'https:'; const cookie = secure ? '__Host-booth' : 'booth';
  const files = new Map<string, { body: Buffer; type: string; tag: string }>(([['/', 'index.html', 'text/html; charset=utf-8'], ['/app.js', 'app.js', 'text/javascript; charset=utf-8'], ['/style.css', 'style.css', 'text/css; charset=utf-8']] as const).map(([path, name, type]) => { const body = readFileSync(join(dist, name)); return [path, { body, type, tag: `"${digest(body.toString('latin1')).toString('hex').slice(0, 20)}"` }]; }));
  const hosts = new Set([config.url.host, `localhost:${config.port}`, `127.0.0.1:${config.port}`]); const origins = new Set([config.url.origin, `http://localhost:${config.port}`, `http://127.0.0.1:${config.port}`]);
  const sessions = new Map<string, { until: number; idle: number }>(); const tries = new Map<string, number[]>(); const wanted = digest(config.password); let streams = 0;

  const token = (req: IncomingMessage): string => { const raw = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(cookie + '='))?.slice(cookie.length + 1) ?? ''; return raw ? digest(raw).toString('hex') : ''; };
  const signedIn = (req: IncomingMessage): boolean => {
    if (config.demo) return true; const key = token(req); const s = sessions.get(key); const now = Date.now(); if (!s) return false;
    if (now > s.until || now > s.idle) { sessions.delete(key); return false; } s.idle = now + DAY; return true;
  };
  const setCookie = (res: ServerResponse, value: string, age: number): void => { res.setHeader('set-cookie', `${cookie}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`); };
  const json = (res: ServerResponse, status: number, body: unknown): void => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body)); };
  const body = async (req: IncomingMessage): Promise<any> => {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Bad(415, 'Not understood.'); let size = 0; const parts: Buffer[] = [];
    for await (const c of req as AsyncIterable<Buffer>) { size += c.length; if (size > 64_000) throw new Bad(413, 'That is too long.'); parts.push(c); }
    try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Bad(400, 'Not understood.'); }
  };
  /** Five wrong passwords a minute from one address, thirty from everywhere. */
  const limited = (key: string, max: number): boolean => { const now = Date.now(); const list = (tries.get(key) ?? []).filter((t) => now - t < 60_000); if (tries.size > 5000) tries.clear(); tries.set(key, list); return list.length >= max; };

  const server = createServer(async (req, res) => {
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v); if (secure) res.setHeader('strict-transport-security', 'max-age=31536000');
    try {
      const url = new URL(req.url ?? '/', 'http://x'); const path = url.pathname;
      if (path === '/healthz') return void res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
      if (!hosts.has(req.headers.host ?? '')) throw new Bad(421, 'Open Fixer\'s Booth at the address in BOOTH_URL.'); // stops other sites pointing their name at this server
      if (req.method === 'GET' && files.has(path)) { const f = files.get(path)!; res.setHeader('etag', f.tag); res.setHeader('cache-control', 'no-cache'); if (req.headers['if-none-match'] === f.tag) return void res.writeHead(304).end(); return void res.writeHead(200, { 'content-type': f.type }).end(f.body); }
      if (!path.startsWith('/api/')) throw new Bad(404, 'Not found.');
      if (req.method === 'POST' && (!origins.has(req.headers.origin ?? '') || !['same-origin', undefined].includes(req.headers['sec-fetch-site'] as string | undefined))) throw new Bad(403, 'That request came from another site.');

      if (path === '/api/me' && req.method === 'GET') return json(res, 200, { name: config.name, in: signedIn(req), demo: config.demo });
      if (path === '/api/login' && req.method === 'POST') {
        const from = req.socket.remoteAddress ?? '?'; const { password } = await body(req); if (limited(from, 5) || limited('*', 30)) throw new Bad(429, 'Too many tries. Wait a minute and try again.');
        if (config.demo || typeof password !== 'string' || !timingSafeEqual(digest(password), wanted)) { for (const k of [from, '*']) tries.get(k)?.push(Date.now()); console.warn('Wrong password from', from); throw new Bad(401, 'That password is not right.'); }
        const value = randomBytes(32).toString('base64url'); if (sessions.size > 50) sessions.delete(sessions.keys().next().value!); sessions.set(digest(value).toString('hex'), { until: Date.now() + 7 * DAY, idle: Date.now() + DAY }); setCookie(res, value, 7 * 86_400); return json(res, 200, { ok: true });
      }
      if (!signedIn(req)) throw new Bad(401, 'Please sign in.');
      if (path === '/api/logout' && req.method === 'POST') { sessions.delete(token(req)); setCookie(res, '', 0); return json(res, 200, { ok: true }); }
      if (path === '/api/act' && req.method === 'POST') { await act(parseAction(await body(req))); return json(res, 200, { ok: true }); }
      if (path === '/api/lines' && req.method === 'GET') { const id = target(url.searchParams.get('id')); await history(id); return json(res, 200, { id, lines: store.lines(id) }); }
      if (path === '/api/card' && req.method === 'GET') { const id = cardID(url.searchParams.get('id')); return json(res, 200, { id, text: await prompt(id) }); }
      if (path === '/api/stream' && req.method === 'GET') {
        if (streams >= 12) throw new Bad(429, 'Fixer\'s Booth is open in too many tabs.'); streams++;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); const send = (event: string, data: string): void => { if (res.writableLength > 2_000_000) res.destroy(); else res.write(`event: ${event}\ndata: ${data}\n\n`); };
        send('state', JSON.stringify(store.state)); send('cards', store.cards); const off = store.subscribe(send); const beat = setInterval(() => { if (signedIn(req)) res.write(': still here\n\n'); else res.end(); }, 20_000);
        res.on('close', () => { streams--; off(); clearInterval(beat); }); return;
      }
      throw new Bad(404, 'Not found.');
    } catch (e) {
      if (res.headersSent) return void res.destroy();
      if (e instanceof Bad) return json(res, e.status, { error: e.message }); if (e instanceof Refused) return json(res, 409, { error: e.message });
      console.error('Request failed:', (e as Error).message); json(res, 502, { error: 'That did not go through. Check the connection to your agents and try again.' });
    }
  });
  server.headersTimeout = 10_000; server.requestTimeout = 30_000; server.maxHeadersCount = 60; return server;
}
