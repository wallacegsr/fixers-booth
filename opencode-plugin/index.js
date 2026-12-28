// Holds an OpenCode job in place, without using any tokens.
//
// A held session stops at whichever comes first: its next model call or its next tool call.
// Nothing is cancelled and nothing is sent to the model; releasing it lets the same call
// carry on. No dependencies and no network access.
//
// OpenCode loads one copy of a plugin per project folder, so the list is shared through
// globalThis: a job can be held or released through any of them.
const store = (globalThis[Symbol.for('booth.hold')] ??= { held: new Set(), gates: new Map(), listeners: new Set() });

const settle = (id) => {
  for (const open of store.gates.get(id) ?? []) open();
  store.gates.delete(id);
};
const tell = (sessionID, state) => { for (const fn of store.listeners) fn({ sessionID, state }); };

async function gate(id) {
  if (!store.held.has(id)) return;
  tell(id, 'held');
  await new Promise((open) => {
    if (!store.gates.has(id)) store.gates.set(id, new Set());
    store.gates.get(id).add(open);
  });
}

const ids = { type: 'object', properties: { sessionIDs: { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 200 } }, required: ['sessionIDs'], additionalProperties: false };
const list = { type: 'object', properties: { held: { type: 'array', items: { type: 'string' } }, waiting: { type: 'array', items: { type: 'string' } } }, required: ['held', 'waiting'], additionalProperties: false };
const Hold = {
  id: 'booth-hold',
  methods: {
    hold: { input: ids, output: list },
    release: { input: ids, output: list },
    list: { input: { type: 'object', additionalProperties: false }, output: list },
  },
  events: {
    changed: { schema: { type: 'object', properties: { sessionID: { type: 'string' }, state: { type: 'string', enum: ['held', 'released'] } }, required: ['sessionID', 'state'], additionalProperties: false } },
  },
};
const now = () => ({ held: [...store.held], waiting: [...store.gates.keys()] });

export default {
  id: 'booth-hold',
  async setup(ctx) {
    const rpc = await ctx.rpc.register(Hold, {
      hold: async ({ sessionIDs }) => { for (const id of sessionIDs) if (id.startsWith('ses')) store.held.add(id); return now(); },
      release: async ({ sessionIDs }) => {
        for (const id of sessionIDs) if (store.held.delete(id)) { settle(id); tell(id, 'released'); }
        return now();
      },
      list: async () => now(),
    });
    const emit = (e) => { void Promise.resolve(rpc.events.emit('changed', e)).catch(() => {}); };
    store.listeners.add(emit);
    await ctx.session.hook('context', (event) => gate(event.sessionID));
    await ctx.tool.hook('execute.before', (event) => gate(event.sessionID));
    return () => { store.listeners.delete(emit); };
  },
};
