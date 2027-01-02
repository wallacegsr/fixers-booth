// What goes along from a plan, a build or a review to who gets it next.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EARLIER, enough, handover, turns } from '../server/handover.ts';

const PNG = 'iVBORw0KGgo=';
const user = (text, ...files) => ({ type: 'user', text, files });
const agent = (...content) => ({ type: 'assistant', content });
const text = (t) => ({ type: 'text', text: t });
const picture = (data = PNG) => ({ data, mime: 'image/png', source: { type: 'inline' }, name: 'picture-1' });
const read = (h) => Buffer.from(h[0].uri.split(',')[1], 'base64').toString();
const hand = (messages, request, gap) => handover(messages.flatMap(turns), request, gap);

test('a file keeps its name when it is handed on, also the second time', () => {
  const file = (name) => ({ data: 'aGk=', mime: 'text/plain', source: { type: 'inline' }, name });
  const names = hand([user('a', file('notes.md'), file('earlier-2-plan.docx'), picture())], 'go').map((f) => f.name);
  assert.deepEqual(names, [EARLIER, 'earlier-1-notes.md', 'earlier-2-plan.docx', 'earlier-picture-3']);
});
test('everything that was said goes along, and nothing of what steps printed', () => {
  const h = hand(
    [
      { type: 'agent-switched', agent: 'plan' },
      user('Make a theme like this', picture(), picture()),
      agent(text('I look first.'), {
        type: 'tool',
        name: 'shell',
        state: { status: 'completed', input: { command: 'ls' }, content: [{ type: 'text', text: 'PRINTED' }] },
      }),
      agent({
        type: 'tool',
        name: 'question',
        state: {
          status: 'completed',
          input: { questions: [{ question: 'Which rooms?' }, { question: 'By night?' }] },
          metadata: { answers: [['Kitchen', 'Study'], []] },
        },
      }),
      agent({
        type: 'tool',
        name: 'shell',
        state: { status: 'error', input: {}, error: { type: 'permission.rejected', message: 'Use pnpm here' } },
      }),
      agent({
        type: 'tool',
        name: 'edit',
        state: {
          status: 'error',
          input: {},
          error: { type: 'permission.rejected', message: 'Permission denied: edit' },
        },
      }),
      agent({ type: 'reasoning', text: 'THOUGHT' }, text('The table: ten rooms.')),
      user('And a cat', picture('iVBORw0KGgoA')),
      agent(text('Go for step 1, as in my earlier table.')),
    ],
    'Build: a theme\n\nCarry out this plan:\n\nGo for step 1, as in my earlier table.',
  );
  const all = read(h);
  const mark = all.match(/\[[0-9a-f]{6}\]/)[0];
  assert.equal(
    all.split('\n\n').slice(1).join('\n\n').replaceAll(mark, '*'),
    [
      '* User:\nMake a theme like this\n[attached as earlier-picture-1]\n[attached as earlier-picture-2]',
      '* Assistant:\nI look first.',
      'Which rooms?',
      '* User:\nKitchen, Study',
      '* Assistant:\nBy night?',
      '* User:\n(no answer)',
      '(did not allow a step) Use pnpm here',
      '* Assistant:\nThe table: ten rooms.',
      '* User:\nAnd a cat\n[attached as earlier-picture-3]',
    ].join('\n\n'),
  );
  assert.match(all, /last answer is not repeated here/);
  assert.deepEqual(
    h.map((f) => f.name),
    [EARLIER, 'earlier-picture-1', 'earlier-picture-2', 'earlier-picture-3'],
  );
  assert.equal(h[3].uri, 'data:image/png;base64,iVBORw0KGgoA');
  assert.equal(h[0].description, undefined);
});

test('a changed answer goes along too, and then the request counts', () => {
  const talk = [user('Review it'), agent(text('Fix A.\nFix B.'))];
  const all = read(hand(talk, 'Fix what this review found:\n\nFix A.'));
  assert.match(all, /Fix B/);
  assert.match(all, /only the request's version counts/);
  assert.ok(!read(hand(talk, 'Fix A.\nFix B.')).includes('Fix B'));
  const long = 'x'.repeat(17_000) + ' the end';
  assert.match(read(hand([user('Plan'), agent(text(long))], long.slice(0, 15_999) + '…')), / the end/);
});

test('who gets it knows that something was taken out', () => {
  const told = /"\[hidden\]" stands for something that looked like a key or password/;
  const plan = (key) => `Put TOKEN=${key} in .env.\n\nThen restart.`;
  const go = (said, answer, request) => read(hand([user(said), agent(text(answer))], request));
  const same = go('Plan it', plan('made-up-value'), 'Build it:\n\n' + plan('[hidden]'));
  assert.match(same, /last answer is not repeated here/);
  assert.match(same, told);
  assert.match(go('Plan it', plan('made-up-value'), 'Only restart.'), told, 'also when you changed it');
  assert.match(go('Use TOKEN=made-up-value', 'Done', 'Done'), told, 'also in what you said');
  assert.ok(!told.test(go('Plan it', plan('[hidden]'), plan('[hidden]'))), 'the answer itself says so');
});

test('a long conversation keeps its start and its end', () => {
  const talk = [user('The very first', picture())];
  for (let i = 0; i < 40; i++) talk.push(user('Question ' + i), agent(text(`Answer ${i} ` + 'x'.repeat(4000))));
  assert.ok(enough(talk.flatMap(turns)));
  const h = hand(talk, 'go');
  const all = read(h);
  assert.ok(all.length < 62_000);
  assert.match(all, /The very first/);
  assert.match(all, /Some messages in between are left out/);
  assert.match(all, /Answer 39/);
  assert.ok(!all.includes('Answer 3 '));
  assert.equal(h[1].name, 'earlier-picture-1');
  assert.equal(h[0].description, 'Too long to send whole. Left out: messages in the middle.');
  const many = hand([user('a', picture()), ...Array.from({ length: 24 }, () => user('b', picture()))], 'go');
  assert.equal(many.length, 13);
  assert.equal(many[0].description, 'Too long to send whole. Left out: 13 pictures.');
  assert.match(read(many), /a file that is not attached here/);
});

test('who cannot see pictures does not get them, and the page says so', () => {
  const doc = { data: 'aGk=', mime: 'text/plain', source: { type: 'inline' }, name: 'notes.md' };
  const go = (...messages) => handover(messages.flatMap(turns), 'go', false, true, true);
  const h = go(user('Like this', picture(), doc), agent(text('Done')), user('', picture('iVBORw0KGgoA')));
  assert.deepEqual(
    h.map((f) => f.name),
    [EARLIER, 'earlier-1-notes.md'],
  );
  assert.equal(h[0].description, "2 pictures left out, because this model can't see pictures.");
  assert.equal(read(h).match(/\[a picture, left out because you can't see pictures\]/g).length, 2);
  assert.match(read(h), /\[attached as earlier-1-notes\.md\]/);
  const both = go(user('a', picture()), ...Array.from({ length: 14 }, () => user('b', { ...doc })));
  assert.equal(
    both[0].description,
    "Too long to send whole. Left out: 2 files. 1 picture left out, because this model can't see pictures.",
  );
});

test('who reviews a build knows what was asked for, and that the builder can be wrong', () => {
  const talk = [user('Build: a theme\n\nTen rooms.'), agent(text('I start.')), agent(text('All ten are there.'))];
  const all = (built) =>
    Buffer.from(
      handover(talk.flatMap(turns), 'Review: a theme\n\nAll ten are there.', false, built)[0].uri.split(',')[1],
      'base64',
    ).toString();
  assert.match(all(true), /starts with what was asked for.*made the changes.*check what it says/);
  assert.match(all(true), /User:\nBuild: a theme\n\nTen rooms\./);
  assert.ok(!all(true).includes('All ten are there.'), 'that is in the request');
  assert.match(all(false), /could not change files/);
});

test('each round takes the earlier conversations along, until it gets too much', () => {
  const earlier = (name, n) => ({
    data: Buffer.from('x'.repeat(n)).toString('base64'),
    mime: 'text/plain',
    source: { type: 'inline' },
    name,
  });
  const files = [earlier(EARLIER, 30_000), earlier('earlier-conversation-2.md', 20_000), picture()];
  const round = (...more) => hand([user('Fix it', ...files, ...more), agent(text('Done'))], 'Done');
  assert.deepEqual(
    round().map((f) => f.name),
    [EARLIER, 'earlier-conversation-1.md', 'earlier-conversation-2.md', 'earlier-picture-3'],
  );
  assert.match(read(round()), /\[attached as earlier-conversation-1\.md\]/);
  const full = round(earlier('earlier-conversation-3.md', 20_000));
  assert.equal(full.length, 4, 'the oldest one stays behind');
  assert.equal(full[0].description, 'Too long to send whole. Left out: 1 file.');
});

test('only what was sent with a message is attached, and keys stay out', () => {
  const h = hand(
    [
      user(
        'Use ghp_abcdefghijklmnopqrstuvwxyz0123456789',
        { data: 'eA==', mime: 'text/plain', source: { type: 'uri', uri: 'file:///workspace/demo/a.ts' }, name: 'a.ts' },
        { data: 'eA==', mime: 'text/html,<b>', source: { type: 'inline' } },
        { data: 'eA==', mime: 'application/pdf', source: { type: 'inline' }, name: 'x.pdf' },
      ),
    ],
    'go',
  );
  assert.ok(!read(h).includes('ghp_'));
  assert.match(read(h), /\[file: a\.ts\]/);
  assert.deepEqual(h.slice(1), [{ uri: 'data:application/pdf;base64,eA==', name: 'earlier-1-x.pdf' }]);
  assert.deepEqual(hand([], 'go'), []);
  assert.deepEqual(hand([agent(text('Only this'))], 'Only this'), []);
});
