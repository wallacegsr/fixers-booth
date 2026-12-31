// Points Hermes at another model server: its address, its key and the model. This goes through the settings service of
// Hermes itself, which writes it to its own settings. Nothing of it is kept or logged here.
import { Refused, clean, type MoveAction } from './store.ts';

/** Hermes needs this much to work with, and refuses a model that has less. */
export const LEAST = 64_000;

export async function move(to: { url: string; key: string }, a: MoveAction): Promise<string> {
  const { host } = new URL(a.url);
  const ask = async (method: string, path: string, body: unknown): Promise<any> => {
    let r: Response;
    try {
      r = await fetch(to.url + path, {
        method,
        headers: { authorization: `Bearer ${to.key}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      throw new Refused(
        "The settings service of Hermes can't be reached. Check HERMES_SETTINGS_URL, and the log of Hermes.",
      );
    }
    if (r.status === 401 || r.status === 403)
      throw new Refused(
        'The settings service of Hermes did not accept HERMES_KEY. HERMES_DASHBOARD_SESSION_TOKEN has to be the same.',
      );
    if (!r.ok) {
      console.error(`Hermes settings answered ${r.status} to ${method} ${path}`);
      throw new Refused(`Hermes did not take that (${r.status}). Its log says why.`);
    }
    return r.json();
  };
  // Hermes saves anything it is given, so whether it works is asked first, from where Hermes runs.
  const seen = await ask('POST', '/api/providers/custom-endpoints/validate', {
    name: host,
    base_url: a.url,
    model: a.model,
    api_key: a.key,
  });
  if (!seen.reachable) throw new Refused(`Hermes can't reach ${host}, so nothing was changed.`);
  if (!seen.ok) throw new Refused(`Nothing was changed. ${clean(seen.message, 300)}`);
  const models = ((seen.models ?? []) as unknown[]).map(String);
  const model = a.model || (models.length === 1 ? models[0]! : '');
  if (!models.includes(model))
    throw new Refused(
      `${model ? `${clean(model, 100)} is not there` : 'There is more than one model there'}. Fill in one of these: ${clean(models.slice(0, 20).join(', '), 600)}.`,
    );
  const done = await ask('POST', '/api/model/set', {
    scope: 'main',
    provider: 'custom',
    model,
    base_url: String(seen.resolved_base_url || a.url),
    api_key: a.key,
    confirm_expensive_model: true,
  });
  if (!done?.ok) throw new Refused('Hermes did not take that. Its log says why.');
  const said = `Hermes uses ${clean(model, 100)} from ${host} now.`;
  return ask('PUT', '/api/config', { config: { model_context_length: a.reads } }).then(
    () => said,
    () => `${said} Its context length could not be set.`,
  );
}
