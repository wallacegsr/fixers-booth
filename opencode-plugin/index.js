// Holds an OpenCode job in place, without using any tokens.
//
// A held session stops at whichever comes first: its next model call or its next tool call.
// Nothing is cancelled and nothing is sent to the model; releasing it lets the same call
// carry on. No dependencies and no network access.
//
// It also keeps the limits of plans and reviews. "Allow always" in an app of OpenCode itself counts for
// everything in a project. Under Plan and Review, a command that it would let run is asked about after all.
//
// And it remembers what ChatGPT and GitHub Copilot say about your plan's limits. They send that
// along with every reply, in a few headers or in a message of its own. Only that is kept. The rest
// is passed over, and sign-ins and keys are not touched.
//
// OpenCode loads one copy of a plugin per project folder, so the list is shared through
// globalThis: a job can be held or released through any of them.
const store = (globalThis[Symbol.for('booth.hold')] ??= { held: new Set(), gates: new Map(), listeners: new Set() });

const limits = (globalThis[Symbol.for('booth.usage')] ??= { seen: new Map(), listeners: new Set() });
const ABOUT =
  /^(?:x-codex-(?:primary|secondary)-(?:used-percent|window-minutes|reset-at)|x-quota-snapshot-\w+|x-usage-ratelimit-\w+)$/;
function note(provider, pairs) {
  const headers = Object.fromEntries(
    [...pairs]
      .filter(([k, v]) => ABOUT.test(k) && String(v).length <= 300)
      .map(([k, v]) => [k, String(v)])
      .slice(0, 20),
  );
  if (!Object.keys(headers).length) return;
  const now = { provider, headers, at: Date.now() };
  limits.seen.set(provider, now);
  for (const fn of limits.listeners) fn(now);
}
/** ChatGPT says the same in a message when the connection stays open. */
function* spoken({ rate_limits: r }) {
  for (const k of ['primary', 'secondary'])
    if (r?.[k])
      for (const [name, from] of [
        ['used-percent', 'used_percent'],
        ['window-minutes', 'window_minutes'],
        ['reset-at', 'reset_at'],
      ])
        if (r[k][from] != null) yield [`x-codex-${k}-${name}`, r[k][from]];
}

const settle = (id) => {
  for (const open of store.gates.get(id) ?? []) open();
  store.gates.delete(id);
};
const tell = (sessionID, state) => {
  for (const fn of store.listeners) fn({ sessionID, state });
};

async function gate(id) {
  if (!store.held.has(id)) return;
  tell(id, 'held');
  await new Promise((open) => {
    if (!store.gates.has(id)) store.gates.set(id, new Set());
    store.gates.get(id).add(open);
  });
}

const ids = {
  type: 'object',
  properties: { sessionIDs: { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 200 } },
  required: ['sessionIDs'],
  additionalProperties: false,
};
const list = {
  type: 'object',
  properties: {
    held: { type: 'array', items: { type: 'string' } },
    waiting: { type: 'array', items: { type: 'string' } },
    guards: { type: 'boolean' },
  },
  required: ['held', 'waiting'],
  additionalProperties: false,
};
const Hold = {
  id: 'booth-hold',
  methods: {
    hold: { input: ids, output: list },
    release: { input: ids, output: list },
    list: { input: { type: 'object', additionalProperties: false }, output: list },
  },
  events: {
    changed: {
      schema: {
        type: 'object',
        properties: { sessionID: { type: 'string' }, state: { type: 'string', enum: ['held', 'released'] } },
        required: ['sessionID', 'state'],
        additionalProperties: false,
      },
    },
  },
};
const one = {
  type: 'object',
  properties: {
    provider: { type: 'string' },
    headers: { type: 'object', additionalProperties: { type: 'string' } },
    at: { type: 'number' },
  },
  required: ['provider', 'headers', 'at'],
  additionalProperties: false,
};
const Usage = {
  id: 'booth-usage',
  methods: {
    get: {
      input: { type: 'object', additionalProperties: false },
      output: {
        type: 'object',
        properties: { seen: { type: 'array', items: one } },
        required: ['seen'],
        additionalProperties: false,
      },
    },
  },
  events: { changed: { schema: one } },
};
let guards = false;
const now = () => ({ held: [...store.held], waiting: [...store.gates.keys()], guards });

export default {
  id: 'booth-hold',
  async setup(ctx) {
    const rpc = await ctx.rpc.register(Hold, {
      hold: async ({ sessionIDs }) => {
        for (const id of sessionIDs) if (id.startsWith('ses')) store.held.add(id);
        return now();
      },
      release: async ({ sessionIDs }) => {
        for (const id of sessionIDs)
          if (store.held.delete(id)) {
            settle(id);
            tell(id, 'released');
          }
        return now();
      },
      list: async () => now(),
    });
    const emit = (e) => {
      void Promise.resolve(rpc.events.emit('changed', e)).catch(() => {});
    };
    store.listeners.add(emit);
    await ctx.session.hook('context', (event) => gate(event.sessionID));
    await ctx.tool.hook('execute.before', (event) => gate(event.sessionID));
    // Fixer's Booth has every command asked about in these jobs, so "allow" can only come from what was saved.
    await ctx.permission.hook('evaluate', async (event) => {
      if (event.action !== 'shell' || event.effect !== 'allow') return;
      const place = await ctx.session.get({ sessionID: event.sessionID }).then(
        (s) => (s.data ?? s).metadata?.booth?.place,
        () => 'unknown',
      );
      if (place && place !== 'room') event.effect = 'ask';
    });
    guards = true;
    const usage = await ctx.rpc.register(Usage, { get: async () => ({ seen: [...limits.seen.values()] }) });
    const pass = (e) => {
      void Promise.resolve(usage.events.emit('changed', e)).catch(() => {});
    };
    limits.listeners.add(pass);
    // Whatever happens here must never get in the way of the reply itself.
    for (const providerID of ['openai', 'github-copilot'])
      await ctx.session.hook(
        'http.response',
        (event) => {
          try {
            note(providerID, event.response.headers);
          } catch {
            /* not important enough */
          }
        },
        { providerID },
      );
    await ctx.session.hook(
      'experimental.ws.receive',
      (event) => {
        try {
          if (event.frame.includes('"codex.rate_limits"')) note('openai', spoken(JSON.parse(event.frame)));
        } catch {
          /* not important enough */
        }
      },
      { providerID: 'openai' },
    );
    return () => {
      store.listeners.delete(emit);
      limits.listeners.delete(pass);
    };
  },
};
