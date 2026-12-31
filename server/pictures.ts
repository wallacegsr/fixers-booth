// Pictures that agents made or looked at. They are read in the OpenCode container, through its API, because that is where they
// are. No model is involved, and nothing but a picture ever comes out: what a file is gets decided by what is in it.
import { posix } from 'node:path';
import type { Run } from './git.ts';
import { Refused } from './store.ts';

/** The pictures in a folder. "name" is the one that was asked for, or empty when it was the folder. */
export interface Shots {
  folder: string;
  name: string;
  names: string[];
  more: boolean;
}
const MOST_NAMES = 300;
const MOST_BYTES = 10_000_000;

/** An address with the picture itself in it, or empty when it is not a picture. An SVG drawn from one runs nothing and loads nothing. */
export function picture(base64: string): string {
  const data = base64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return '';
  const start = Buffer.from(data.slice(0, 5600), 'base64');
  const is = (hex: string, at = 0): boolean => start.subarray(at, at + hex.length / 2).toString('hex') === hex;
  const type = is('89504e470d0a1a0a')
    ? 'png'
    : is('ffd8ff')
      ? 'jpeg'
      : is('474946383961') || is('474946383761')
        ? 'gif'
        : is('52494646') && is('57454250', 8)
          ? 'webp'
          : /^\ufeff?\s*(?:<\?xml[^>]{0,200}>\s*)?(?:<!--(?:(?!-->)[^]){0,2000}-->\s*)?(?:<!DOCTYPE svg[^>]{0,300}>\s*)?<svg[\s>]/i.test(
                start.toString('utf8'),
              )
            ? 'svg+xml'
            : '';
  return type && `data:image/${type};base64,${data}`;
}

/** Finds what an agent named: from the folder of the job, or else in one of the folders it named with it. */
const LIST = `unset CDPATH; cd -- "$1" 2>/dev/null
f=$2; shift 2; p=
case $f in '~/'*) f=$HOME/\${f#??};; esac
for d in '' "$@"; do
if [ -z "$d" ]; then q=$f; else case $f in /*) break;; esac; q=\${d%/}/$f; fi
[ -e "$q" ] && { p=$q; break; }
done
[ "$p" ] || exit 4
n=; [ -d "$p" ] || { n=$(basename -- "$p"); p=$(dirname -- "$p"); }
cd -- "$p" 2>/dev/null || exit 4
printf '%s\\0%s\\0' "$(pwd -P)" "$n"
find . -maxdepth 1 -type f \\( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.gif' -o -iname '*.webp' -o -iname '*.svg' \\) -print0 2>/dev/null | head -c 200000`;
const READ = `[ -f "$1" ] || exit 4
[ "$(wc -c <"$1")" -le ${MOST_BYTES} ] || exit 5
base64 <"$1"`;

export class Pictures {
  #run: Run;
  constructor(run: Run) {
    this.#run = run;
  }
  /** "dir" is the folder of the job, and "near" has the folders that were named along with the path. */
  async list(dir: string, path: string, near: string[]): Promise<Shots> {
    const { code, out } = await this.#run(LIST, [dir, path, ...near], 20);
    if (code !== 0) throw new Refused('That is not in the OpenCode container, or no longer there.');
    const [folder = '', name = '', ...rest] = out.split('\0');
    const names = rest
      .slice(0, -1) // the last one can be cut off, and is empty otherwise
      .map((n) => n.replace(/^\.\//, ''))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (name && !names.includes(name)) throw new Refused('That is not a picture that can be shown here.');
    if (!names.length) throw new Refused('There are no pictures in that folder.');
    const at = Math.max(0, Math.min(names.indexOf(name) - 20, names.length - MOST_NAMES));
    return { folder, name, names: names.slice(at, at + MOST_NAMES), more: names.length > MOST_NAMES };
  }
  async read(path: string): Promise<string> {
    if (posix.normalize(path) !== path || !path.startsWith('/')) throw new Refused('That is not a picture.');
    const { code, out } = await this.#run(READ, [path], 30, MOST_BYTES * 1.4);
    if (code === 5) throw new Refused('That picture is too large to show here.');
    if (code !== 0) throw new Refused('That picture is no longer there.');
    const src = picture(out);
    if (!src) throw new Refused('That is not a picture that can be shown here.');
    return src;
  }
}
