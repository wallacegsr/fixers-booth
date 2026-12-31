// The forms that point Hermes at another model server, and that add models to OpenCode.
import { el } from './dom.js';

const field = (props) => el('input', { type: 'text', autocomplete: 'off', spellcheck: false, ...props });
const label = (text, node) => el('label', {}, text, node);
const GUIDE = 'https://github.com/wallacegsr/fixers-booth/blob/main/docs/install.md#change-the-model-server-of-hermes';

/** The form that points Hermes at another model server. */
export function createMove({ send, onDone }) {
  const url = field({ maxLength: 500, placeholder: 'http://192.168.1.20:8080/v1' });
  const key = field({ type: 'password', maxLength: 1000, autocomplete: 'new-password' });
  const model = field({ maxLength: 300, placeholder: 'Only needed if there are several' });
  const reads = field({ type: 'number', min: 64_000, max: 10_000_000, step: 'any', value: 64_000 });
  const said = el('p', { class: 'hint', role: 'status' });
  const go = el('button', { class: 'act main' }, 'Switch Hermes over');
  const say = (text, bad = false) => {
    said.textContent = text;
    said.classList.toggle('warn', bad);
  };
  const parts = [
    label('Address', url),
    label('Key, if it needs one', key),
    label('Model', model),
    label('Context length, in tokens', reads),
    el(
      'p',
      { class: 'hint' },
      'No more than the server gives the model. Hermes needs at least 64000. It checks the server first, and then uses it everywhere, without a restart. The key goes to Hermes and is not kept here.',
    ),
    el('div', { class: 'row' }, go),
  ];
  const how = el(
    'p',
    { class: 'hint' },
    'This needs a few lines in your compose file once. ',
    el('a', { href: GUIDE, target: '_blank', rel: 'noreferrer' }, 'The install guide'),
    ' has them.',
  );
  const form = el(
    'form',
    {
      class: 'supply',
      hidden: true,
      onsubmit: async (e) => {
        e.preventDefault();
        if (go.disabled) return;
        go.disabled = true;
        say('Hermes is checking that server…');
        try {
          const { text } = await send({
            type: 'move',
            url: url.value,
            key: key.value,
            model: model.value.trim(),
            reads: +reads.value,
          });
          key.value = '';
          say(text);
          onDone();
        } catch (err) {
          say(err.message, true);
        }
        go.disabled = false;
      },
    },
    parts,
    how,
    said,
  );
  return {
    form,
    toggle(ready) {
      form.hidden = !form.hidden;
      for (const p of parts) p.hidden = !ready;
      how.hidden = ready;
      say('');
      if (!form.hidden && ready) url.focus();
    },
  };
}

export function createSupply({ send, offers, onDone }) {
  let list = null;
  let busy = false;
  const from = el(
    'select',
    { 'aria-label': 'Where the models come from', onchange: () => (say(''), show()) },
    el('option', { value: 'ollama' }, 'Ollama'),
    el('option', { value: 'server' }, 'Another model server'),
    el('option', { value: 'key' }, 'A provider, with a key'),
  );
  const url = field({ maxLength: 500, placeholder: 'http://ollama:11434' });
  const reads = field({ type: 'number', min: 2000, max: 10_000_000, step: 'any', value: 64000 });
  const names = el('datalist', { id: 'offers' });
  const provider = field({ maxLength: 200, placeholder: 'Type to search' });
  provider.setAttribute('list', 'offers');
  const key = field({ type: 'password', maxLength: 1000, autocomplete: 'new-password' });
  const [atUrl, atReads, atProvider, atKey] = [
    label('Address', url),
    label('Context length, in tokens', reads),
    label('Provider', provider),
    label('Key', key),
  ];
  const hint = el('p', { class: 'hint' });
  const said = el('p', { class: 'hint', role: 'status' });
  const add = el('button', { class: 'act main' }, 'Add to OpenCode');
  const form = el(
    'form',
    {
      id: 'supply',
      class: 'supply',
      hidden: true,
      onsubmit: async (e) => {
        e.preventDefault();
        if (busy) return;
        const kind = from.value;
        const typed = provider.value.trim().toLowerCase();
        const one = list?.find((o) => [o.id, o.name.toLowerCase()].includes(typed));
        if (kind === 'key' && !one) return say('Pick a provider from the list.', true);
        busy = add.disabled = true;
        say(kind === 'key' ? 'Adding it…' : 'Looking for models there…');
        try {
          const { text } = await send(
            kind === 'key'
              ? { type: 'supply', from: kind, provider: one.id, key: key.value }
              : {
                  type: 'supply',
                  from: kind,
                  url: url.value,
                  key: kind === 'server' ? key.value : '',
                  reads: +reads.value,
                },
          );
          key.value = '';
          say(text);
          onDone();
        } catch (err) {
          say(err.message, true);
        }
        busy = add.disabled = false;
      },
    },
    label('From', from),
    atUrl,
    atReads,
    atProvider,
    names,
    atKey,
    hint,
    el('div', { class: 'row' }, add),
    said,
  );
  function say(text, bad = false) {
    said.textContent = text;
    said.classList.toggle('warn', bad);
  }
  function show() {
    const kind = from.value;
    atUrl.hidden = atReads.hidden = kind === 'key';
    atProvider.hidden = kind !== 'key';
    atKey.hidden = kind === 'ollama';
    atKey.firstChild.textContent = kind === 'server' ? 'Key, if it needs one' : 'Key';
    hint.textContent =
      kind === 'key'
        ? 'The key goes to OpenCode and is not kept here. To sign in with a plan, such as ChatGPT or Claude, use /connect in OpenCode.'
        : kind === 'ollama'
          ? 'Give the number of OLLAMA_CONTEXT_LENGTH on your Ollama, which cuts off anything longer without saying so.'
          : 'For servers that speak the OpenAI language, such as LM Studio, vLLM or llama.cpp.';
    if (kind === 'key' && !list)
      offers().then(
        (got) => {
          list = got;
          names.replaceChildren(...got.map((o) => el('option', { value: o.name }, o.on ? 'has a key' : '')));
        },
        (err) => say(err.message, true),
      );
  }
  show();
  return {
    form,
    /** Opens or closes the form. "near" is the server that Hermes uses, to fill in. */
    toggle(near) {
      form.hidden = !form.hidden;
      if (form.hidden) return;
      say('');
      if (near && !url.value) {
        url.value = near;
        from.value = near.endsWith(':11434') ? 'ollama' : 'server';
      }
      show();
      from.focus();
    },
  };
}
