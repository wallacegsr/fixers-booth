// Reads what agents send: a whole answer, or a stream of events.
import { Refused } from './store.ts';

/** The whole answer as text, unless it is so long that it would fill the memory. */
async function whole(response: Response, most = 32_000_000): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const c of response.body ?? []) {
    size += c.length;
    if (size > most) throw new Refused('That is too large to show here.');
    parts.push(c);
  }
  return Buffer.concat(parts).toString('utf8');
}
/** What a server answered. An error has the status and the reason with it, for those who can do something about it. */
export async function answer<T>(response: Response, who: string, to: string): Promise<T> {
  const text = await whole(response);
  if (response.ok) return (text ? JSON.parse(text) : null) as T;
  let why = '';
  try {
    why = String(JSON.parse(text).message ?? '');
  } catch {
    /* it gave no reason */
  }
  const error = new Error(`${who} answered ${response.status} to ${to}`) as Error & { status: number; why: string };
  error.status = response.status;
  error.why = why;
  throw error;
}
/** Reads a server-sent event stream. Ends when the connection does. */
export async function* sse(response: Response): AsyncGenerator<{ event: string; data: string }> {
  if (!response.body) return;
  const decoder = new TextDecoder();
  let buffer = '';
  let half = '';
  for await (const chunk of response.body) {
    // A line can end in the middle of a "\r\n". The first half waits for the next piece.
    let text = half + decoder.decode(chunk, { stream: true });
    half = text.endsWith('\r') ? '\r' : '';
    if (half) text = text.slice(0, -1);
    const from = Math.max(0, buffer.length - 1);
    buffer += text.replaceAll('\r\n', '\n');
    if (buffer.length > 32_000_000) throw new Error('event too large');
    for (let end = buffer.indexOf('\n\n', from); end >= 0; end = buffer.indexOf('\n\n')) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = '';
      const data: string[] = [];
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  }
}
