// Files to send along with a prompt: pasted, dropped or picked. Pictures are made smaller here, which costs fewer tokens and
// leaves out what a camera writes in a photo, such as where it was taken. Everything else becomes text, or stays a PDF.
import { el } from './dom.js';
import { office } from './office.js';

/** The same as on the server, see server/attach.ts. */
const MOST = 8;
const MOST_SENT = 14_000_000;
const MOST_READ = 400_000;
/** Larger than this, models make it smaller themselves or charge more for it. */
const SIDE = 1568;
const PNG = 500_000;
const ROOM = 1_400_000;

async function smaller(file) {
  const image = await createImageBitmap(file);
  for (let side = SIDE; ; side *= 0.75) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const canvas = el('canvas', {
      width: Math.max(1, Math.round(image.width * scale)),
      height: Math.max(1, Math.round(image.height * scale)),
    });
    const c = canvas.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    if (png.length <= PNG) return png;
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = '#fff';
    c.fillRect(0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL('image/jpeg', 0.88);
    if (jpeg.length <= ROOM || side < 400) return jpeg;
  }
}

/** The text in a file, or nothing if it is something else. Older Windows programs write text in another way. */
export function decoded(bytes) {
  const as = (name) => new TextDecoder(name, { fatal: name === 'utf-8' }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as('utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as('utf-16be');
  if (bytes.includes(0)) return null;
  try {
    return as('utf-8');
  } catch {
    const odd = bytes.reduce((n, b) => n + Number(b < 9 || (b > 13 && b < 32)), 0);
    return odd ? null : as('windows-1252');
  }
}
const starts = (bytes, ...those) => those.every((b, i) => bytes[i] === b);
const tokens = (text) => {
  const n = Math.round(text.length / 4000);
  return n ? `about ${n}k tokens` : 'under 1k tokens';
};
const asData = (what, type) =>
  new Promise((done, failed) => {
    const r = new FileReader();
    r.onload = () => done(r.result);
    r.onerror = failed;
    r.readAsDataURL(new Blob([what], { type }));
  });

/** What is wrong with a file, in words for the person who added it. */
class Odd extends Error {}
/** Makes one file ready. What is in it counts, not what it is called. */
async function ready(file) {
  const name = file.name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(-200) || 'file';
  if (file.type.startsWith('image/') && file.type !== 'image/svg+xml')
    try {
      return { name: '', uri: await smaller(file), read: 0 };
    } catch {
      throw new Odd('This browser cannot read that picture.');
    }
  if (file.size > 50_000_000) throw new Odd(`"${name}" is too large to send along.`);
  const bytes = new Uint8Array(
    await file.arrayBuffer().catch(() => {
      throw new Odd(`"${name}" could not be read. A folder can't be sent along.`);
    }),
  );
  if (starts(bytes, 0x25, 0x50, 0x44, 0x46, 0x2d)) {
    const mb = bytes.length / 1e6;
    return {
      name,
      uri: await asData(bytes, 'application/pdf'),
      read: 0,
      note: `PDF, ${mb < 0.1 ? 'under 0.1' : mb.toFixed(1)} MB`,
    };
  }
  if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0))
    throw new Odd(
      `"${name}" is from an old version of Office, or has a password. Save it as .docx, .xlsx, .pptx or PDF.`,
    );
  let text = null;
  let note = '';
  if (starts(bytes, 0x50, 0x4b, 3, 4)) {
    text = await office(bytes).catch(() => {
      throw new Odd(`"${name}" could not be read. It may be damaged.`);
    });
    note = 'text only, ';
  } else text = decoded(bytes);
  if (text === null && /\.(?:od[pst]|pages|numbers|key)$/i.test(name))
    throw new Odd(`"${name}" can't be read here. Save it as .docx, .xlsx, .pptx or PDF.`);
  if (text === null)
    throw new Odd(
      `The agents can't read "${name}" when it's sent along. Put it in the project folder and name it in your request.`,
    );
  if (!text.trim()) throw new Odd(`There is no text in "${name}".`);
  return { name, uri: await asData(text, 'text/plain'), read: text.length, note: note + tokens(text) };
}

/** "box" is where the prompt is written and "strip" shows the files. Without "button" in sight, nothing can be added. */
export function createFiles({ box, button, strip, warn }) {
  const all = new Map(); // by draft, because each agent has a draft of its own
  let key = '';
  let hidden = false;
  let busy = Promise.resolve();
  const list = () => all.get(key) ?? [];
  const keep = (k, files) => {
    if (files.length) all.set(k, files);
    else all.delete(k);
    if (k === key) draw();
  };
  function draw() {
    strip.hidden = !list().length;
    strip.replaceChildren(
      ...list().map((f, i) => {
        const name = hidden ? 'Hidden' : f.name || `Picture ${i + 1}`;
        return el(
          'span',
          {},
          f.name || hidden
            ? el('b', { title: name }, name, f.note && el('small', {}, f.note))
            : el('img', { src: f.uri, alt: name }),
          el(
            'button',
            {
              type: 'button',
              title: 'Leave this out',
              'aria-label': `Leave out ${name}`,
              onclick: () => {
                keep(
                  key,
                  list().filter((x) => x !== f),
                );
                box.focus();
              },
            },
            '×',
          ),
        );
      }),
    );
  }
  function add(files) {
    if (button.hidden) return; // nothing can be changed about it any more
    const to = key;
    const sum = (now, of) => now.reduce((n, f) => n + of(f), 0);
    busy = busy.then(async () => {
      for (const file of files) {
        if ((all.get(to) ?? []).length >= MOST) return warn(`Send at most ${MOST} files at once.`);
        try {
          const f = await ready(file);
          const now = [...(all.get(to) ?? []), f];
          if (f.read && sum(now, (x) => x.read) > MOST_READ)
            throw new Odd(
              `"${f.name}" makes it too much text to send along. Put it in the project folder and name it in your request. The agent then reads only what it needs.`,
            );
          if (sum(now, (x) => x.uri.length) > MOST_SENT)
            throw new Odd('Those files are too large together. About 10 MB fits.');
          keep(to, now);
        } catch (e) {
          warn(e instanceof Odd ? e.message : `"${file.name}" could not be read.`);
        }
      }
      return undefined;
    });
  }
  const input = el('input', {
    type: 'file',
    multiple: true,
    hidden: true,
    onchange: () => {
      add([...input.files]);
      input.value = '';
      box.focus();
    },
  });
  button.after(input);
  box.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'u' || !e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || button.hidden) return;
    e.preventDefault();
    input.click();
  });
  box.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    const text = e.clipboardData?.getData('text/plain').trim();
    // Something copied from a document can come with a picture of itself. Then the text is what was meant. A file that was
    // copied can come with its name.
    if (!files.length || (text && !files.some((f) => text.split('\n').includes(f.name)))) return;
    e.preventDefault();
    add(files);
  });
  // Files can be dropped anywhere on the page. Without this, the browser would leave the page and open them.
  const over = (on) => box.form.toggleAttribute('data-drop', on);
  const here = () => !!box.offsetParent && !button.hidden && !document.querySelector('dialog[open]');
  const files = (e) => e.dataTransfer?.types.includes('Files');
  document.addEventListener('dragover', (e) => {
    if (!files(e)) return;
    e.preventDefault();
    over(here());
  });
  document.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) over(false);
  });
  document.addEventListener('drop', (e) => {
    over(false);
    if (!files(e)) return;
    e.preventDefault();
    if (here()) add([...e.dataTransfer.files]);
  });
  draw();
  return {
    /** Shows the files of another draft. */
    use(k) {
      if (k === key) return;
      key = k;
      draw();
    },
    /** What to send, once all of them are ready. */
    async ready() {
      await busy;
      return list().map(({ name, uri }) => ({ name, uri }));
    },
    /** Lets you pick files. */
    pick: () => input.click(),
    any: () => list().length > 0,
    clear: (k) => keep(k, []),
    hide(on) {
      hidden = on;
      draw();
    },
  };
}
