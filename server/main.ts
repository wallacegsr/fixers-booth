import { loadConfig, type Config } from './config.ts';
import { Demo } from './demo.ts';
import { HERMES, HermesLink } from './hermes.ts';
import { serve } from './http.ts';
import { OpenCode } from './opencode.ts';
import { Refused, Store, type Action, type Backend } from './store.ts';

let config: Config; try { config = loadConfig(); } catch (e) { console.error((e as Error).message); process.exit(1); }
const store = new Store(config.name, config.demo, config.gauge); const demo = config.demo ? new Demo(store) : null;
const opencode: Backend | null = demo ?? (config.opencode.url ? new OpenCode(config, store) : null); const hermes: Backend | null = demo ?? (config.hermes.url ? new HermesLink(config, store) : null);
const pick = (id: string): Backend => { const b = id === HERMES ? hermes : opencode; if (!b) throw new Refused(id === HERMES ? 'Hermes is not set up.' : 'OpenCode is not set up.'); return b; };

const server = serve(config, store, (a: Action) => pick(a.type === 'start' ? 'job' : a.id).act(a), (id) => pick(id).history(id));
for (const b of new Set([opencode, hermes])) b?.start();
server.listen(config.port, config.host, () => {
  console.log(`${config.name} is open at ${config.url.origin}${config.demo ? ' (demo, made-up data)' : ''}`);
  if (!config.demo && config.url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(config.url.hostname)) console.warn('BOOTH_URL is not https, so your password and your agents\' output cross the network unencrypted. Put it behind HTTPS, for example with Tailscale Serve.');
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { for (const b of new Set([opencode, hermes])) b?.stop(); server.closeAllConnections(); server.close(() => process.exit(0)); });
