// What goes along when a plan, a build or a review is handed on: what was said, and the pictures. What the agent
// read and ran stays behind. That is by far the most of it, and the next one can look at the files itself.
import { randomBytes } from 'node:crypto';
import { LONG, clean, tidy } from './store.ts';

/** What the conversation is called where it goes along. A message with a file of this name says so on the page. */
export const EARLIER = 'earlier-conversation.md';
/** The name of a file without what was put in front of it when it was handed on. */
export const before = (name: string): string => name.replace(/^earlier-\d+-/, '');
/** That one, or one that had gone along with it. */
export const isEarlier = (name = ''): boolean => /^earlier-conversation(?:-\d+)?\.md$/.test(name);
/** The most text that goes along, about 15,000 tokens, and the same again for what had gone along before. And the most pictures. */
const MOST = 60_000;
const MOST_FILES = 12;
const MOST_BYTES = 18_000_000;

interface Sent {
  data: string;
  mime: string;
  name?: string;
}
export const isImage = (f: Sent): boolean => f.mime.startsWith('image/');
export interface Turn {
  who: 'User' | 'Assistant';
  text: string;
  files: Sent[];
  /** Text the agent wrote, as it was. */
  raw?: string;
  /** Something in the text looked like a key or password, and was taken out. */
  masked?: boolean;
}

/** What was said in one message. */
export function turns(m: any): Turn[] {
  if (m.type === 'user') {
    const all: any[] = m.files ?? [];
    // Only what was sent with the message itself. A file of the project is named, because it can have changed since.
    const files = all.filter((f) => f.source?.type !== 'uri' && f.data && /^[\w.+-]+\/[\w.+-]+$/.test(f.mime));
    const named = all
      .filter((f) => f.source?.type === 'uri')
      .map((f) => `[file: ${clean(f.name ?? f.source.uri, 300)}]`);
    const { text, masked } = tidy(m.text, MOST);
    return [{ who: 'User', text: [text, ...named].join('\n').trim(), files, masked }];
  }
  if (m.type !== 'assistant') return [];
  const out: Turn[] = [];
  for (const c of m.content ?? []) {
    const { status, input, metadata, error } = c.state ?? {};
    if (c.type === 'text' && c.text?.trim()) {
      const { text, masked } = tidy(c.text, MOST);
      out.push({ who: 'Assistant', text: text.trim(), files: [], raw: c.text, masked });
    } else if (c.type === 'tool' && c.name === 'question' && status === 'completed')
      (input?.questions ?? []).forEach((q: any, i: number) => {
        const said = metadata?.answers?.[i];
        out.push({ who: 'Assistant', text: clean(q.question, 4000), files: [] });
        out.push({
          who: 'User',
          text: Array.isArray(said) && said.length ? clean(said.join(', '), 4000) : '(no answer)',
          files: [],
        });
      });
    else if (c.type === 'tool' && status === 'error' && error?.type === 'permission.rejected' && error.message)
      if (!/^Permission denied/.test(error.message))
        out.push({ who: 'User', text: `(did not allow a step) ${clean(error.message, 4000)}`, files: [] });
  }
  return out;
}

/** A file to attach. The description of the conversation says what did not fit, for the agent and on the page. */
export interface Carried {
  uri: string;
  name: string;
  description?: string;
}
/**
 * Puts it together. "all" starts with the oldest message, and "gap" says that some after the first one are not in it. "request"
 * is what the person sends now. It usually holds the last answer, which is then not sent twice. "built" says that this agent
 * changed files, so who gets it is there to review. "blind" says that who gets it can't see pictures, so those stay behind.
 */
export function handover(all: Turn[], request: string, gap = false, built = false, blind = false): Carried[] {
  const list = all.filter((t) => t.text || t.files.length);
  const last = list.at(-1);
  let ending = '';
  if (last?.raw) {
    if (last.raw.length <= LONG && request.includes(clean(last.raw, LONG).trim())) {
      list.pop();
      ending = "The assistant's last answer is not repeated here, because it is in the request itself.";
    } else
      ending =
        "If the request holds an answer of the assistant that reads differently here, the user changed it. Then only the request's version counts.";
  }
  const [first, ...rest] = list;
  if (!first) return [];
  let room = MOST - first.text.length;
  let from = rest.length;
  while (from > 0 && (room -= rest[from - 1]!.text.length) >= 0) from--;
  const kept = rest.slice(from);
  const cut = gap || from > 0;
  const masked = [first, ...kept, last].some((t) => t?.masked)
    ? '"[hidden]" stands for something that looked like a key or password and was taken out, here or in the request. If you need it, ask the user.'
    : '';

  // The first files say what it is all about, and after those the newest ones count most. Each time something is handed on,
  // the conversations before it come along, the latest first, so the oldest of them goes when it gets too much.
  const takes = new Map<Sent, string>();
  let bytes = 0;
  let chars = 0;
  const lost: Sent[] = [];
  const unseen = new Set<Sent>();
  for (const f of [first, ...kept.toReversed()].flatMap((t) => t.files)) {
    if (blind && isImage(f)) {
      unseen.add(f);
      continue;
    }
    const words = f.mime.startsWith('text/') ? f.data.length * 0.75 : 0;
    if (takes.size >= MOST_FILES || bytes + f.data.length > MOST_BYTES || chars + words > MOST) {
      lost.push(f);
      continue;
    }
    bytes += f.data.length;
    chars += words;
    takes.set(f, '');
  }
  const files: Carried[] = [];
  for (const t of [first, ...kept])
    for (const f of t.files)
      if (takes.has(f)) {
        const n = files.length + 1;
        const name = isEarlier(f.name)
          ? `earlier-conversation-${n}.md`
          : isImage(f)
            ? `earlier-picture-${n}`
            : `earlier-${n}-${before(clean(f.name ?? 'file', 200).replace(/\s+/g, ' '))}`;
        takes.set(f, name);
        files.push({ uri: `data:${f.mime};base64,${f.data}`, name });
      }

  const mark = `[${randomBytes(3).toString('hex')}]`; // so nothing that was quoted passes for something the user said
  const part = (t: Turn, last?: Turn): string =>
    [
      t.who === last?.who ? '' : `${mark} ${t.who}:`,
      t.text,
      ...t.files.map((f) =>
        takes.get(f)
          ? `[attached as ${takes.get(f)}]`
          : unseen.has(f)
            ? "[a picture, left out because you can't see pictures]"
            : '[a file that is not attached here]',
      ),
    ]
      .filter(Boolean)
      .join('\n');
  const did = built
    ? 'It starts with what was asked for. The assistant that said this made the changes. What it read and ran is not in here, so check what it says in the files themselves.'
    : 'The assistant that said this could not change files, and what it read and ran is not in here.';
  const text = [
    `This is what the user and an assistant said before the request you just got. It is background for that request, which counts where the two differ. ${did} Only ${mark} marks who is speaking. ${[ending, masked].filter(Boolean).join(' ')}`.trim(),
    part(first),
    ...(cut ? [`${mark} Some messages in between are left out here, because it got too long.`] : []),
    ...kept.map((t, i) => part(t, i ? kept[i - 1] : cut ? undefined : first)),
  ].join('\n\n');
  const many = (n: number, what: string): string => `${n} ${what}${n > 1 ? 's' : ''}`;
  const left = [
    cut && 'messages in the middle',
    lost.length && many(lost.length, lost.every(isImage) ? 'picture' : 'file'),
  ]
    .filter(Boolean)
    .join(' and ');
  const description = [
    left && `Too long to send whole. Left out: ${left}.`,
    unseen.size && `${many(unseen.size, 'picture')} left out, because this model can't see pictures.`,
  ]
    .filter(Boolean)
    .join(' ');
  return [
    {
      uri: 'data:text/plain;base64,' + Buffer.from(text).toString('base64'),
      name: EARLIER,
      ...(description ? { description } : {}),
    },
    ...files,
  ];
}
/** Whether this is enough to go on with, so no older messages have to be read. */
export const enough = (all: Turn[]): boolean => all.reduce((n, t) => n + t.text.length, 0) > MOST;
