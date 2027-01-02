// A scripted stand-in for a language model, so tests never use real tokens.
// The last user message decides what it does:
//   say <text>        reply with text
//   run <command>     one shell call, then a short reply (⏎ stands for a line break)
//   swap <a> <b> [f]  replace a with b in README.md or in f, then a short reply
//   loop <n>          n shell calls one after another
//   delegate <text>   start a subagent with that prompt
//   slow <seconds>    trickle a reply out
//   both [[..], ..]   several tools at the same time, as [name, input]
//   fail [with <text>] refuse the request, in those words
// Models whose name is in "blind" refuse pictures, as a server does that was started without them.
//   ask <text>        ask the person a question with two choices
//   tool <name> <json> call any tool
import { createServer } from 'node:http';

export function fakeModel({ headers, same }) {
  const calls = [];
  const blind = new Set();
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    if (!req.url.endsWith('/chat/completions')) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(raw);
    const text = (m) =>
      typeof m.content === 'string' ? m.content : (m.content ?? []).map((p) => p.text ?? '').join('\n');
    const isTitle = !body.tools?.length;
    const at = body.messages.findLastIndex(
      (m) => m.role === 'user' && /^\s*(say|run|swap|loop|delegate|slow|fail|ask|tool|both)\b/m.test(text(m)),
    );
    const ask = at < 0 ? '' : text(body.messages[at]);
    const [, verb = 'say', rest = 'ok'] =
      ask.match(/^\s*(say|run|swap|loop|delegate|slow|fail|ask|tool|both)\b[ :]*(.*)$/m) ?? [];
    const done = body.messages.slice(at + 1).filter((m) => m.role === 'tool').length;
    calls.push({
      rest,
      model: body.model,
      tools: (body.tools ?? []).map((t) => t.function.name),
      messages: body.messages,
    });
    const pictures = body.messages.some(
      (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'),
    );
    const no =
      blind.has(body.model) && pictures
        ? 'this server was started without image input (--vision), so it cannot read images'
        : verb === 'fail' && !isTitle && (rest.match(/^with (.*)/)?.[1] ?? 'The fake model was told to fail.');
    if (no) {
      res
        .writeHead(400, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: { message: no, type: 'invalid_request_error' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', ...headers });
    const id = 'chatcmpl-' + calls.length;
    const send = (delta, finish = null, extra = {}) =>
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`,
      );
    const end = (finish) => {
      send({}, finish);
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 0, model: body.model, choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } })}\n\n`,
      );
      res.end('data: [DONE]\n\n');
    };
    const callAll = (list) => {
      send({
        role: 'assistant',
        tool_calls: list.map(([name, args], index) => ({
          index,
          id: `${same ?? 'call_' + calls.length}${index ? `_${index}` : ''}`,
          type: 'function',
          function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
        })),
      });
      end('tool_calls');
    };
    const call = (name, args) => callAll([[name, args]]);
    if (isTitle) {
      send({ role: 'assistant', content: 'Sample title' });
      end('stop');
      return;
    }
    if (verb === 'run' && !done)
      return call('shell', { command: rest.replaceAll('⏎', '\n'), description: 'Run a command' });
    if (verb === 'swap' && !done) {
      const [a, b, path = 'README.md'] = rest.split(' ');
      return call('edit', { path, oldString: a, newString: b });
    }
    if (verb === 'loop' && done < Number(rest))
      return call('shell', { command: `sleep 0.3 && echo step ${done + 1}`, description: `Step ${done + 1}` });
    if (verb === 'delegate' && !done) {
      const t = body.tools.find((x) => x.function.name === 'subagent');
      return call('subagent', {
        agent: 'general',
        description: 'Helper job',
        prompt: rest,
        ...(t?.function.parameters.properties.background ? { background: false } : {}),
      });
    }
    if (verb === 'ask' && !done)
      return call('question', {
        questions: [
          {
            question: rest,
            header: 'Choice',
            options: [
              { label: 'Left', description: 'Go left' },
              { label: 'Right', description: 'Go right' },
            ],
          },
        ],
      });
    if (verb === 'tool' && !done) {
      const [, name, args] = rest.match(/^(\S+) (.*)$/);
      return call(name, JSON.parse(args));
    }
    if (verb === 'both' && !done) return callAll(JSON.parse(rest));
    if (verb === 'slow') {
      send({ role: 'assistant', content: '' });
      for (let i = 0; i < Number(rest) * 4 && !res.destroyed; i++) {
        send({ content: 'word ' });
        await new Promise((r) => setTimeout(r, 250));
      }
      end('stop');
      return;
    }
    send({ role: 'assistant', content: verb === 'say' ? rest : 'Finished.' });
    end('stop');
  });
  return {
    calls,
    blind,
    listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port))),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
