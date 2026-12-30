// The few things Fixer's Booth keeps between restarts, in the folder BOOTH_DATA.
import { renameSync, writeFileSync } from 'node:fs';

/** Writes a file in one go, so a crash in the middle never leaves half of it. */
export function keep(file: string, data: object): void {
  writeFileSync(file + '.new', JSON.stringify({ version: 1, ...data }), { mode: 0o600 });
  renameSync(file + '.new', file);
}
