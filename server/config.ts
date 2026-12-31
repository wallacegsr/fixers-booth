// All settings come from the environment. Any secret can also be given as NAME_FILE.
import { readFileSync } from 'node:fs';
import type { AlertConfig } from './alerts.ts';

const env = (name: string): string => {
  const file = process.env[name + '_FILE'];
  return (file ? readFileSync(file, 'utf8') : (process.env[name] ?? '')).trim();
};
const link = (name: string): string => {
  const v = env(name);
  if (!v) return '';
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new Error(`${name} is not a web address. It should look like https://name.example`);
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error(`${name} must start with http:// or https://`);
  return u.origin;
};

/** Something like "60s" would otherwise count as no number at all, and quietly do nothing. */
function number(name: string, usual: number, least: number): number {
  const v = env(name);
  if (!v) return usual;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, such as ${usual}.`);
  return Math.max(least, n);
}
/** Where alerts go. The whole address counts, and it is a secret, so what is wrong with it is said without repeating it. */
function alertsTo(): string {
  const v = env('BOOTH_ALERT_URL');
  if (!v) return '';
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw new Error('BOOTH_ALERT_URL is not a web address. It should look like https://ntfy.sh/your-topic');
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error('BOOTH_ALERT_URL must start with http:// or https://');
  if (u.username || u.password)
    throw new Error('Leave the name and password out of BOOTH_ALERT_URL. Put a token in BOOTH_ALERT_TOKEN instead.');
  if (!u.pathname.replace(/\/+$/, ''))
    throw new Error('BOOTH_ALERT_URL has no topic in it. It should look like https://ntfy.sh/your-topic');
  u.pathname = u.pathname.replace(/\/+$/, '');
  return u.href;
}

export interface Config {
  name: string;
  host: string;
  port: number;
  url: URL;
  password: string;
  demo: boolean;
  workspace: string;
  keepHours: number;
  gauge: number;
  checkSeconds: number;
  data: string;
  /** The address of its own that running apps are shown at. Off without one. */
  preview: { url: URL | null; port: number };
  alerts: AlertConfig;
  opencode: { url: string; user: string; password: string; page: string };
  /** "settings" is where its settings service answers, for pointing it at another model server. */
  hermes: { url: string; key: string; page: string; settings: string };
}

export function loadConfig(): Config {
  const demo = env('BOOTH_DEMO') === 'true';
  const port = number('BOOTH_PORT', 8700, 1);
  const config: Config = {
    name: env('BOOTH_NAME') || "Fixer's Booth",
    host: env('BOOTH_HOST') || '127.0.0.1',
    port,
    demo,
    url: new URL(link('BOOTH_URL') || `http://localhost:${port}`),
    password: env('BOOTH_PASSWORD'),
    workspace: (env('BOOTH_WORKSPACE') || '/workspace').replace(/\/+$/, ''),
    keepHours: number('BOOTH_KEEP_HOURS', 12, 0),
    gauge: number('BOOTH_TOKEN_GAUGE', 1_000_000, 1),
    checkSeconds: number('BOOTH_CHECK_SECONDS', 30, 1),
    data: env('BOOTH_DATA'),
    preview: {
      url: link('BOOTH_PREVIEW_URL') ? new URL(link('BOOTH_PREVIEW_URL')) : null,
      port: number('BOOTH_PREVIEW_PORT', 8701, 1),
    },
    alerts: {
      url: alertsTo(),
      token: env('BOOTH_ALERT_TOKEN'),
      seconds: number('BOOTH_ALERT_SECONDS', 60, 30),
    },
    opencode: {
      url: link('OPENCODE_URL'),
      user: env('OPENCODE_USER') || 'opencode',
      password: env('OPENCODE_PASSWORD'),
      page: link('OPENCODE_PAGE'),
    },
    hermes: {
      url: link('HERMES_URL'),
      key: env('HERMES_KEY'),
      page: link('HERMES_PAGE'),
      settings: link('HERMES_SETTINGS_URL'),
    },
  };
  // The demo has no login, so it must never be able to reach real agents.
  if (demo) {
    config.opencode.url = '';
    config.hermes.url = '';
    config.hermes.settings = '';
    config.data = '';
    config.alerts.url = '';
    config.preview.url = null;
    return config;
  }
  const { url: apps, port: door } = config.preview;
  if (apps?.origin === config.url.origin || (apps && door === port))
    throw new Error(
      "BOOTH_PREVIEW_URL needs another address and port than Fixer's Booth itself: an app shown there could otherwise press its buttons.",
    );
  if (apps?.protocol === 'http:' && config.url.protocol === 'https:')
    throw new Error('BOOTH_PREVIEW_URL must start with https:// too, or browsers refuse to show it inside the page.');
  if (!config.password)
    throw new Error(
      'Set BOOTH_PASSWORD to at least 12 characters (or BOOTH_DEMO=true to look around with made-up data).',
    );
  if (config.password.length < 12)
    throw new Error(
      `BOOTH_PASSWORD must be at least 12 characters, but only ${config.password.length} arrived. If you typed more, look for a $ in it: Docker Compose and Portainer treat $ and what follows as a variable and drop it. Use letters and digits only, or write $$ for each $.`,
    );
  if (!config.opencode.url && !config.hermes.url) throw new Error('Set OPENCODE_URL, HERMES_URL or both.');
  if (config.hermes.url && !config.hermes.key)
    throw new Error('HERMES_URL needs HERMES_KEY, the same value as API_SERVER_KEY in Hermes.');
  return config;
}
