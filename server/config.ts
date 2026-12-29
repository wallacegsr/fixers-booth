// All settings come from the environment. Any secret can also be given as NAME_FILE.
import { readFileSync } from 'node:fs';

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
  opencode: { url: string; user: string; password: string; page: string };
  hermes: { url: string; key: string; page: string };
}

export function loadConfig(): Config {
  const demo = env('BOOTH_DEMO') === 'true';
  const port = Number(env('BOOTH_PORT') || 8700);
  const config: Config = {
    name: env('BOOTH_NAME') || "Fixer's Booth",
    host: env('BOOTH_HOST') || '127.0.0.1',
    port,
    demo,
    url: new URL(link('BOOTH_URL') || `http://localhost:${port}`),
    password: env('BOOTH_PASSWORD'),
    workspace: (env('BOOTH_WORKSPACE') || '/workspace').replace(/\/+$/, ''),
    keepHours: Number(env('BOOTH_KEEP_HOURS') || 12),
    gauge: Number(env('BOOTH_TOKEN_GAUGE') || 1_000_000),
    checkSeconds: Math.max(1, Number(env('BOOTH_CHECK_SECONDS') || 30)),
    data: env('BOOTH_DATA'),
    opencode: {
      url: link('OPENCODE_URL'),
      user: env('OPENCODE_USER') || 'opencode',
      password: env('OPENCODE_PASSWORD'),
      page: link('OPENCODE_PAGE'),
    },
    hermes: { url: link('HERMES_URL'), key: env('HERMES_KEY'), page: link('HERMES_PAGE') },
  };
  // The demo has no login, so it must never be able to reach real agents.
  if (demo) {
    config.opencode.url = '';
    config.hermes.url = '';
    config.data = '';
    return config;
  }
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
