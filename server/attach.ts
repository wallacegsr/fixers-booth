// What you send along with a prompt: pictures, text and PDFs, each as an address that holds the file itself. They go to the
// agent and are not kept here. The page has already turned other kinds into one of these, see web/src/attach.js.
import { randomBytes } from 'node:crypto';
import { clean } from './store.ts';

/** A picture has no name of its own. */
export interface Sent {
  name: string;
  uri: string;
}
/** Together, in base64: about 10 MB. And the most text, which an agent reads whole: about 100,000 tokens. */
export const MOST_SENT = 14_000_000;
export const MOST_READ = 400_000;
export const MOST_FILES = 8;
const PICTURE = /^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[A-Za-z0-9+/]*={0,2}$/;
const PDF = /^data:application\/pdf;base64,JVBERi0[A-Za-z0-9+/]*={0,2}$/;
const TEXT = /^data:text\/plain;base64,[A-Za-z0-9+/]+={0,2}$/;
const NAME = /^[^\u0000-\u001f\u007f/\\]{1,200}$/;

const utf8 = new TextDecoder('utf-8', { fatal: true });
/** The text in a file, or nothing when it is another kind. */
const textOf = (f: Sent): string | null => {
  if (!f.uri.startsWith('data:text/')) return null;
  return utf8.decode(Buffer.from(f.uri.slice(f.uri.indexOf(',') + 1), 'base64'));
};
export const isPicture = (f: Sent): boolean => f.uri.startsWith('data:image/');

/**
 * Says what is wrong with files, or nothing. An address of a file or a web page must never get through: the agent would open
 * it. OpenCode looks at what is in a file and drops what it can't use without a word, so text has to be text.
 */
export function wrong(files: Sent[]): string {
  if (files.length > MOST_FILES) return `Send at most ${MOST_FILES} files at once.`;
  if (files.reduce((n, f) => n + f.uri.length, 0) > MOST_SENT) return 'Those files are too large together.';
  let read = 0;
  for (const f of files) {
    if (PICTURE.test(f.uri)) continue;
    if (!NAME.test(f.name) || !(PDF.test(f.uri) || TEXT.test(f.uri))) return 'That kind of file cannot be sent.';
    try {
      const text = textOf(f) ?? '';
      if (text.includes('\0')) return 'That kind of file cannot be sent.';
      read += text.length;
    } catch {
      return 'That kind of file cannot be sent.';
    }
  }
  return read > MOST_READ ? 'That is too much text to send along.' : '';
}

/** What was said, and below it what went along: "[+ 2 pictures, notes.md]". Of the files themselves nothing is kept. */
export const pictured = (text: string, n: number, names: string[] = [], earlier = false): string => {
  const along = [
    earlier && 'the conversation before it',
    n && (n === 1 ? 'a picture' : `${n} pictures`),
    ...names.slice(0, MOST_FILES).map((s) => clean(s, 80).replace(/\s+/g, ' ')),
    names.length > MOST_FILES && `${names.length - MOST_FILES} more`,
  ].filter(Boolean);
  return along.length ? `${text}\n[+ ${along.join(', ')}]`.trim() : text;
};
/** The same for what is about to be sent. */
export const shown = (text: string, files: Sent[] = [], earlier = false): string =>
  pictured(
    text,
    files.filter(isPicture).length,
    files.filter((f) => !isPicture(f)).map((f) => f.name),
    earlier,
  );

/** Files as part of a message, for an agent that takes no others. The sign in front keeps a file from ending itself early. */
export function within(files: Sent[]): string {
  const mark = randomBytes(4).toString('hex');
  return files
    .map((f) => {
      const text = textOf(f);
      return text === null ? '' : `\n\n[Attached file ${mark}: ${f.name}]\n${text.trimEnd()}\n[End of file ${mark}]`;
    })
    .join('');
}
const WITHIN = /\n\n\[Attached file ([0-9a-f]{8}): ([^\n]{1,200})\]\n[\s\S]*?\n\[End of file \1\]/g;
/** The first words of a message, which may be cut off in the middle of a file. */
export const opening = (text: string): string => text.replace(/\s*\[Attached file [0-9a-f]{8}: [\s\S]*$/, '');
/** Takes them out again, and says what they were called. */
export function without(text: string): { text: string; names: string[] } {
  const names: string[] = [];
  const rest = text.replace(WITHIN, (_, __, name: string) => {
    names.push(name);
    return '';
  });
  return { text: rest, names };
}
