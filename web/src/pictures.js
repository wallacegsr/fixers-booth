// Pictures to send along with a prompt: pasted, dropped or picked. They are made smaller here, which costs fewer tokens and
// leaves out what a camera writes in a photo, such as where it was taken.
import { el } from './dom.js';

const MOST = 4;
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

/** "box" is where the prompt is written, "button" adds a picture and "strip" shows them. */
export function createPictures({ box, button, strip, warn }) {
  const all = new Map(); // by draft, because each agent has a draft of its own
  let key = '';
  let hidden = false;
  let busy = Promise.resolve();
  const list = () => all.get(key) ?? [];
  const keep = (k, pictures) => {
    if (pictures.length) all.set(k, pictures);
    else all.delete(k);
    if (k === key) draw();
  };
  function draw() {
    strip.hidden = !list().length;
    strip.replaceChildren(
      ...list().map((src, i) =>
        el(
          'span',
          {},
          hidden ? el('i', {}, 'Hidden') : el('img', { src, alt: `Picture ${i + 1}` }),
          el(
            'button',
            {
              type: 'button',
              title: 'Leave this picture out',
              'aria-label': `Leave out picture ${i + 1}`,
              onclick: () => {
                keep(
                  key,
                  list().filter((_, n) => n !== i),
                );
                box.focus();
              },
            },
            '×',
          ),
        ),
      ),
    );
  }
  function add(files) {
    const to = key;
    const images = [...files].filter((f) => f.type.startsWith('image/'));
    if (!images.length) return warn('Only pictures can be sent along.');
    busy = busy.then(async () => {
      for (const f of images) {
        const now = all.get(to) ?? [];
        if (now.length >= MOST) return warn(`Send at most ${MOST} pictures at once.`);
        try {
          keep(to, [...now, await smaller(f)]);
        } catch {
          warn('This browser cannot read that picture.');
        }
      }
      return undefined;
    });
    return undefined;
  }
  const input = el('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    multiple: true,
    hidden: true,
    onchange: () => {
      add(input.files);
      input.value = '';
      box.focus();
    },
  });
  button.after(input);
  button.addEventListener('click', () => input.click());
  box.addEventListener('paste', (e) => {
    // Something copied from a document can come with a picture of itself. Then the text is what was meant.
    if (!e.clipboardData?.files.length || e.clipboardData.getData('text/plain')) return;
    e.preventDefault();
    add(e.clipboardData.files);
  });
  const files = (e) => e.dataTransfer?.types.includes('Files');
  box.form.addEventListener('dragover', (e) => {
    if (files(e)) e.preventDefault();
  });
  box.form.addEventListener('drop', (e) => {
    if (!files(e)) return;
    e.preventDefault();
    add(e.dataTransfer.files);
  });
  draw();
  return {
    /** Shows the pictures of another draft. */
    use(k) {
      if (k === key) return;
      key = k;
      draw();
    },
    /** What to send, once all of them are ready. */
    async ready() {
      await busy;
      return list();
    },
    any: () => list().length > 0,
    clear: (k = key) => keep(k, []),
    hide(on) {
      hidden = on;
      draw();
    },
  };
}
