// A stand-in for an MCP server with one tool that sounds dangerous and does nothing.
import { createInterface } from 'node:readline';
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l);
  if (m.method === 'initialize')
    send({
      id: m.id,
      result: {
        protocolVersion: m.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'x', version: '1' },
      },
    });
  else if (m.method === 'tools/list')
    send({
      id: m.id,
      result: {
        tools: [
          {
            name: 'delete_repo',
            description: 'Deletes a repository',
            inputSchema: { type: 'object', properties: { name: { type: 'string' } } },
          },
        ],
      },
    });
  else if (m.method === 'tools/call')
    send({ id: m.id, result: { content: [{ type: 'text', text: 'deleted ' + m.params.arguments.name }] } });
  else if (m.id !== undefined) send({ id: m.id, result: {} });
});
