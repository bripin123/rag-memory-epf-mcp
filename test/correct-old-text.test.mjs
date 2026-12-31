// correctObservation must change the statement the caller means, not whatever row the id names.
// Real case (2026-08-01): a correction meant for the "대가(…)" line replaced the "실측 확증" line right
// before it. The id was valid, so nothing failed, and the wrong line stayed active for five months.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test, after } from 'node:test';
import { client, value } from './helpers/db-client.mjs';
import { makeManager, installFakeEmbedder } from './helpers/engine-test-db.mjs';

const { manager: m, dir, cleanup } = await makeManager();
after(cleanup);
installFakeEmbedder(m);

let seq = 0;
async function entity(...observations) {
  const name = `Guard ${++seq}`;
  const [row] = await m.createEntities([{ name, entityType: 'CONCEPT', observations }]);
  return { name, ids: row.observation_ids };
}
const active = name => m.db.prepare(`SELECT o.content FROM entity_observations o JOIN entities e ON e.id = o.entity_id
  WHERE e.name = ? AND o.status = 'active' ORDER BY o.projection_order`).pluck().all(name);
const correct = (observation_id, old_text, content = 'corrected') =>
  m.correctObservation({ observation_id, old_text, content });

// Everything a correction can touch: revisions, events, projection, vectors, KG chunks, search index.
const TABLES = ['entities', 'observation_roots', 'entity_observations', 'observation_sources', 'observation_events',
  'entity_embedding_metadata', 'entity_embeddings', 'chunk_metadata', 'chunks', 'entities_fts'];
const state = () => JSON.stringify(TABLES.map(t => m.db.prepare(`SELECT * FROM ${t}`).all()),
  (_, v) => (typeof v === 'bigint' ? String(v) : v));
async function refused(args, reason) {
  const before = state();
  let message;
  await assert.rejects(() => correct(...args), e => { message = e.message; return reason.test(message); });
  assert.ok(state() === before, 'a refused correction changed the database');
  return message;
}

const PROOF = '[2026-08-01] 실측 확증: 두 회차 모두 같은 줄에서 멈췄다';
const COST = '[2026-08-01] 대가(반드시 같이 적을 것): 색인이 한 번 더 돈다';

test('2026-08-01: an id for the neighbouring line is refused, and the error names the right one', async () => {
  const { name, ids: [proof, cost] } = await entity(PROOF, COST);
  await m.generateKnowledgeGraphChunks();
  const message = await refused([proof, '대가(반드시 같이 적을 것)', '대가(반드시 같이 적을 것): 두 번 돈다'], /Nothing was changed/);
  assert.ok(message.includes(cost), 'the error should name the observation that does hold the words');
  assert.ok(!message.includes('실측 확증'), 'printing the text of the wrong line invites copying it back');
  assert.deepEqual(active(name), [PROOF, COST]);
  await correct(cost, '대가(반드시 같이 적을 것)', '[2026-08-01] 대가(반드시 같이 적을 것): 두 번 돈다');
  assert.deepEqual(active(name), [PROOF, '[2026-08-01] 대가(반드시 같이 적을 것): 두 번 돈다']);
});

test('words found in no active line are refused', async () => {
  const { ids: [id] } = await entity('uses FTS5');
  const message = await refused([id, 'uses LIKE'], /no active observation/i);
  assert.ok(!message.includes('uses FTS5'));
});

test('words that several active lines share are refused with the count, and longer words pass', async () => {
  const { name, ids } = await entity('Status: red', 'Status: green', 'Status: blue', 'note');
  await refused([ids[1], 'Status:'], /\b3 active observations/);
  await correct(ids[1], 'Status: green', 'Status: done');
  assert.match(active(name)[1], /Status: done$/);
});

test('only active lines of the same entity count', async () => {
  const { ids } = await entity('Phase one', 'Phase two', 'Phase three');
  await entity('Phase elsewhere');
  await m.retractObservation(ids[0]);
  await correct(ids[1], 'Phase two', 'moved on');
  await correct(ids[2], 'Phase', 'finished');
});

test('success returns the replaced line in full next to the new id', async () => {
  const { ids: [id] } = await entity('[2026-01-02] the server listens on port 80');
  const result = await correct(id, 'port 80', '[2026-01-02] the server listens on port 81');
  assert.deepEqual(result.replaced, { observation_id: id, content: '[2026-01-02] the server listens on port 80' });
  const row = m.db.prepare(`SELECT content, status FROM entity_observations WHERE observation_id = ?`).get(result.observation_id);
  assert.deepEqual(row, { content: '[2026-01-02] the server listens on port 81', status: 'active' });
});

test('identical lines, and a line contained in a longer one, can still be corrected by quoting the whole line', async () => {
  const { name, ids } = await entity('[2026-01-01] keep', '[2026-01-01] drop', '[2026-01-01] keep going');
  await correct(ids[1], 'drop', '[2026-01-01] keep');               // now two identical lines, both inside the third
  await refused([ids[0], 'keep'], /3 active observations/);
  await correct(ids[0], '[2026-01-01] keep', '[2026-01-01] first');
  assert.deepEqual(active(name), ['[2026-01-01] first', '[2026-01-01] keep', '[2026-01-01] keep going']);
});

test('same words under two dates: the date tells them apart', async () => {
  const { name, ids } = await entity('[2026-01-01] done', '[2026-01-02] open');
  await correct(ids[1], 'open', '[2026-01-02] done');
  const second = m.db.prepare(`SELECT observation_id FROM entity_observations WHERE content = '[2026-01-02] done' AND status = 'active'`).pluck().get();
  await refused([ids[0], 'done'], /2 active observations/);
  await refused([ids[0], '[2026-01-02] done'], /Nothing was changed/);
  await correct(second, '[2026-01-02] done', '[2026-01-03] closed');
  assert.deepEqual(active(name), ['[2026-01-01] done', '[2026-01-03] closed']);
});

test('blank, punctuation-only and date-only words identify nothing', async () => {
  const { ids: [id] } = await entity('[2026-01-01] a line. With a dot');
  for (const nothing of ['', ' \n\t', '.', '[2026-01-01]', '[2026-01-01] ']) await refused([id, nothing], /old_text/);
  await refused([id, '2026-01-01'], /no active observation/i);      // the label is not part of the statement
});

test('a line that is nothing but its date label can still be corrected', async () => {
  const { name, ids: [id] } = await entity('[2026-01-01 note]');
  await correct(id, '[2026-01-01 note]', '[2026-01-01] text');
  assert.deepEqual(active(name), ['[2026-01-01] text']);
});

test('Hangul form and line breaks do not decide the match', async () => {
  for (const [stored, given] of [['NFC', 'NFD'], ['NFD', 'NFC']]) {
    const { ids: [id] } = await entity('기억을 고치는\n  장치'.normalize(stored), 'other');
    await correct(id, '고치는 장치'.normalize(given));
  }
  const { ids: [id] } = await entity('각도'.normalize('NFD'));
  await refused([id, '가'], /no active observation/i);              // a syllable is not half of another one
});

test('a superseded id still gets the status error, and an unknown id its own', async () => {
  const { ids: [id] } = await entity('first text');
  await correct(id, 'first text', 'second text');
  await refused([id, 'first text'], /only 'active'/);
  await refused(['no-such-id', 'first text'], /not found/);
});

test('an old caller can repair its call from the error alone', async () => {
  const c = client(join(dir, 'stdio.db'));
  try {
    await c.init();
    const listed = (await c.ask('tools/list')).result.tools.find(t => t.name === 'correctObservation');
    assert.ok(listed.inputSchema.required.includes('old_text'));
    const [made] = value(await c.call('createEntities', { entities: [{ name: 'Old', entityType: 'CONCEPT', observations: ['port 80'] }] }));
    const old = { observation_id: made.observation_ids[0], content: 'port 81', change_kind: 'correction', reason: 'typo' };
    const history = async () => value(await c.call('getObservationHistory', { entity_name: 'Old' }));
    const before = await history();
    const { result } = await c.call('correctObservation', old);
    assert.equal(result.isError, true);
    for (const needed of [/old_text/, /Nothing was changed/, /words from the observation you mean to replace/, /\{observation_id, old_text, content/]) {
      assert.match(result.content[0].text, needed);
    }
    assert.ok(!result.content[0].text.includes('port 80'));
    assert.deepEqual(await history(), before);
    const fixed = value(await c.call('correctObservation', { ...old, old_text: 'port 80' }));
    assert.equal(fixed.replaced.observation_id, old.observation_id);
    assert.match(fixed.replaced.content, /port 80$/);
    assert.equal((await history()).roots[0].revisions[1].observation_id, fixed.observation_id);
  } finally { await c.end(); }
});

test('a direct caller without old_text is refused too', async () => {
  const { ids: [id] } = await entity('direct');
  for (const missing of [undefined, null, 7]) await refused([id, missing], /old_text is required/);
});
