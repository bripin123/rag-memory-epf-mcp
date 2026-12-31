// Correcting, retracting and purging must hit the statement the caller means, not whatever row the id names.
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
const correct = (observation_id, old_text, content = 'corrected', whole_line) =>
  m.correctObservation({ observation_id, old_text, content, whole_line });

const retract = (observation_id, old_text, whole_line) => m.retractObservation({ observation_id, old_text, whole_line, reason: 'test' });
const purge = (observation_id, old_text, whole_line, confirm = 'PURGE') =>
  m.purgeObservation({ observation_id, old_text, whole_line, confirm });

// Everything a correction can touch: revisions, events, projection, vectors, KG chunks, search index.
const TABLES = ['entities', 'observation_roots', 'entity_observations', 'observation_sources', 'observation_events',
  'entity_embedding_metadata', 'entity_embeddings', 'chunk_metadata', 'chunks', 'entities_fts'];
const state = () => JSON.stringify(TABLES.map(t => m.db.prepare(`SELECT * FROM ${t}`).all()),
  (_, v) => (typeof v === 'bigint' ? String(v) : v));
async function refused(args, reason, act = correct) {
  const before = state();
  let message;
  await assert.rejects(() => act(...args), e => { message = e.message; return reason.test(message); });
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
  await retract(ids[0], 'Phase one');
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

test('a line contained in a longer one: the search returns the short line, and its words alone do not pass', async () => {
  const SHORT = '[2026-08-01] 대가: 색인 1회', LONG = '[2026-08-01] 대가: 색인 1회와 재시작 1회';
  const { name, ids: [long, short] } = await entity(LONG, SHORT);
  const found = await m.getObservationHistory({ entity_name: name, status: 'active', contains: SHORT, limit: 1 });
  assert.equal(found.roots[0].revisions[0].observation_id, short);
  const message = await refused([short, SHORT], /2 active observations/);      // the caller meant the longer line
  assert.match(message, /whole_line: true/);
  const { observation_id: longer } = await correct(long, '재시작 1회', '[2026-08-01] 대가: 색인 1회와 재시작 2회');
  await refused([longer, SHORT, 'x', true], /not exactly the whole text/);
  await correct(short, SHORT, '[2026-08-01] 대가: 색인 2회', true);             // and the short line is still correctable
  assert.deepEqual(active(name), ['[2026-08-01] 대가: 색인 1회와 재시작 2회', '[2026-08-01] 대가: 색인 2회']);
});

test('with whole_line, observation_id decides between identical lines', async () => {
  const { name, ids } = await entity('[2026-01-01] keep', '[2026-01-01] drop');
  await correct(ids[1], 'drop', '[2026-01-01] keep');
  await refused([ids[0], '[2026-01-01] keep'], /2 active observations/);
  await correct(ids[0], '[2026-01-01] keep', '[2026-01-01] first', true);
  assert.deepEqual(active(name), ['[2026-01-01] first', '[2026-01-01] keep']);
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

test('blank text, punctuation, numbers and dates identify nothing', async () => {
  const { ids: [id] } = await entity('[2026-01-01] a line. With 1 dot');
  for (const nothing of ['', ' \n\t', '.', '1', '2026-01-01', '[2026-01-01]']) {
    await refused([id, nothing], /old_text must contain words/);
  }
});

test('a line that is nothing but its date label can still be corrected', async () => {
  const { name, ids: [id] } = await imported('[2026-01-01]');
  assert.match(await refused([id, '[2026-01-01]'], /old_text must contain words/), /whole_line: true/);
  await correct(id, '[2026-01-01]', '[2026-01-01] text', true);
  assert.deepEqual(active(name), ['[2026-01-01] text']);
});

// importGraph stores text as it comes: no date label is added and blank lines are kept.
async function imported(...contents) {
  const { name, ids } = await entity(...contents.map((_, i) => `placeholder ${i}`));
  const dump = await m.exportGraph();
  const own = rows => rows.filter(r => ids.includes(r.observation_id));
  const observations = own(dump.entity_observations);
  const roots = observations.map(o => o.root_id);
  await m.deleteEntities([name]);
  await m.importGraph({
    entities: dump.entities.filter(e => e.name === name),
    observation_roots: dump.observation_roots.filter(r => roots.includes(r.root_id)),
    entity_observations: observations.map(o => ({ ...o, content: contents[ids.indexOf(o.observation_id)] })),
    observation_events: dump.observation_events.filter(e => roots.includes(e.root_id)),
  });
  assert.deepEqual(active(name), contents);
  return { name, ids };
}

test('imported blank lines can be corrected', async () => {
  const { name, ids } = await imported('', '', ' \t\n', '!');
  for (const [i, own] of ['', '', ' \t\n', '!'].entries()) {
    await refused([ids[i], own], /old_text must contain words/);
    await correct(ids[i], own, `[2026-01-01] line ${i}`, true);
  }
  assert.deepEqual(active(name), [0, 1, 2, 3].map(i => `[2026-01-01] line ${i}`));
});

test('words inside a leading bracket count, whatever separates them', async () => {
  for (const gap of ['\n', '\r', '\u2028', '\u2029', ' ']) {
    const { ids } = await imported('[2026-08-01] 대가: 색인 1회', `[2026-08-01 memo${gap}대가] 검증 2회`);
    await refused([ids[0], '대가'], /2 active observations/);
    await correct(ids[1], `memo${gap}대가`);
  }
});

test('whole_line means exactly the stored text: spacing and Unicode form count', async () => {
  const { ids: [broken, wide, nfd] } = await imported('[2026-08-01] 검증\n2회', '[2026-08-01] 검증  2회', '각도'.normalize('NFD'));
  for (const id of [broken, wide]) await refused([id, '[2026-08-01] 검증 2회', 'x', true], /not exactly the whole text/);
  await refused([nfd, '각도'.normalize('NFC'), 'x', true], /not exactly the whole text/);
  await refused([wide, '[2026-08-01] 검증\n2회', 'x', true], new RegExp(`It is in observation ${broken}`));
  await correct(broken, '[2026-08-01] 검증\n2회', 'another session was first', true);
  await refused([wide, '[2026-08-01] 검증\n2회', 'x', true], /no active observation/i);   // the line meant is gone: no stand-in
  await correct(wide, '[2026-08-01] 검증  2회', 'y', true);
  await correct(nfd, '각도'.normalize('NFD'), 'z', true);
});

test('whole_line is only the boolean true, also for a direct caller', async () => {
  const { ids: [id] } = await entity('[2026-08-01] 색인', '[2026-08-01] 색인 둘');
  for (const no of [false, 'false', 'true', 1]) await refused([id, '[2026-08-01] 색인', 'x', no], /2 active observations/);
});

test('whole_line with the id of another line never asks for more words', async () => {
  const { ids } = await imported('같다', '같다', '다르다');
  const message = await refused([ids[2], '같다', 'x', true], /in 2 active observations/);
  assert.doesNotMatch(message, /more words/);
});

test('Hangul form does not decide the match', async () => {
  for (const [stored, given] of [['NFC', 'NFD'], ['NFD', 'NFC']]) {
    const { ids: [id] } = await entity('기억을 고치는 장치'.normalize(stored), 'other');
    await correct(id, '고치는 장치'.normalize(given));
  }
  const { ids: [id] } = await entity('각도'.normalize('NFD'));
  for (const form of ['NFC', 'NFD']) await refused([id, '가'.normalize(form)], /no active observation/i);   // a syllable is not half of another one
  const { ids: [diagonal, price] } = await imported('대각선 방향'.normalize('NFD'), '대가 둘'.normalize('NFD'));
  for (const act of [correct, retract, purge]) {
    await refused([diagonal, '대가'.normalize('NFD')], /is not in observation .* in 2 (active observation|revision)s/, act);
  }
  await correct(price, '대가'.normalize('NFC'));
});

test('text or an id cut inside a character is refused', async () => {
  const { ids: [id] } = await entity('비용🐬');
  for (const act of [correct, retract, purge]) {
    await refused([id, '비용🐱'.slice(0, -1)], /cut inside a character/, act);
    await refused([`${id}\ud800`, '비용'], /invalid_observation_id/, act);
  }
});

test('spacing counts: a neighbour never stands in for a line another session already corrected', async () => {
  const { ids: [meant, neighbour] } = await imported('검증\n2회 끝', '검증  2회 끝');
  await refused([neighbour, '검증\n2회'], new RegExp(`It is in observation ${meant}`));
  await correct(meant, '검증\n2회', 'corrected elsewhere');
  await refused([neighbour, '검증\n2회'], /no active observation/i);
});

test('every line that the contains filter finds is counted', async () => {
  const { name, ids: [, sale] } = await imported('Cafe\u0301 closes at 18', 'Cafe sale ends at 19');
  const found = await m.getObservationHistory({ entity_name: name, status: 'active', contains: 'Cafe', limit: 1 });
  assert.equal(found.matched_roots, 2);
  await refused([sale, 'Cafe'], /2 active observations/);
  await correct(sale, 'Cafe sale');
});

test('the count is the same whichever id is given, and a named observation accepts the call', async () => {
  const { ids } = await imported('Cafe sale', 'Cafe\u0301 closes', 'Cafe extra', 'other');
  for (const act of [correct, retract, purge]) for (const id of ids) await refused([id, 'Cafe'], /old_text is (not )?in .*\b3 (active observation|revision)s/, act);
  const two = await imported('Cafe sale', 'Cafe\u0301 closes');
  assert.ok(!(await refused([two.ids[1], 'Cafe'], /\b2 active observations/)).includes(two.ids[0]), 'it named a line that would refuse the same words');
  const { ids: [plain, partial] } = await imported('other', '대각선'.normalize('NFD'));
  assert.ok(!(await refused([plain, '대가'.normalize('NFD')], /No active observation/)).includes(partial));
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
    assert.match(listed.inputSchema.properties.whole_line.description, /entire line, exactly as stored/);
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
    // whole_line survives the MCP boundary: a part of the line is refused, the entire line passes
    const whole = { observation_id: fixed.observation_id, content: 'port 82', whole_line: true };
    assert.match((await c.call('correctObservation', { ...whole, old_text: 'port 81' })).result.content[0].text, /not exactly the whole text/);
    const full = (await history()).roots[0].revisions[1].content;
    assert.equal(value(await c.call('correctObservation', { ...whole, old_text: full })).replaced.content, full);
  } finally { await c.end(); }
});

test('a direct caller without old_text is refused too', async () => {
  const { ids: [id] } = await entity('direct');
  for (const missing of [undefined, null, 7]) await refused([id, missing], /old_text is required/);
  await assert.rejects(() => m.correctObservation(id, 'new text', 'correction', 'old positional call'), /old_text is required/);
});

test('retract: the id of the neighbouring line is refused, and the right one returns the retracted line', async () => {
  const { name, ids: [proof, cost] } = await entity(PROOF, COST);
  await m.generateKnowledgeGraphChunks();
  const message = await refused([proof, '대가(반드시 같이 적을 것)'], /Nothing was changed/, retract);
  assert.ok(message.includes(cost));
  assert.ok(!message.includes('실측 확증'));
  assert.deepEqual(await retract(cost, '대가(반드시 같이 적을 것)'), { observation_id: cost, status: 'retracted', content: COST });
  assert.deepEqual(active(name), [PROOF]);
  await refused([cost, '대가'], /illegal transition/, retract);
  await m.restoreObservation(cost, 'restore still takes the id alone');
  assert.deepEqual(active(name), [PROOF, COST]);
});

test('retract: shared words are refused, and whole_line reaches one of two identical lines', async () => {
  const { name, ids } = await imported('same', 'same', 'same but longer');
  await refused([ids[0], 'same'], /3 active observations/, retract);
  await retract(ids[0], 'same', true);
  assert.deepEqual(active(name), ['same', 'same but longer']);
});

const revisions = async name => (await m.getObservationHistory({ entity_name: name })).roots.flatMap(r => r.revisions.map(v => v.content));

test('purge: the id of the neighbouring line is refused, and the reply never repeats the erased text', async () => {
  const { name, ids: [proof, cost] } = await entity(PROOF, COST);
  await m.generateKnowledgeGraphChunks();
  const message = await refused([proof, '대가(반드시 같이 적을 것)'], /Nothing was changed/, purge);
  assert.ok(message.includes(cost));
  assert.ok(!message.includes('실측 확증'));
  await refused([cost, '대가(반드시', false, 'yes'], /confirm='PURGE'/, purge);
  assert.deepEqual(await purge(cost, '대가(반드시'), { purged: 1, revisions: [{ revision_no: 1, status: 'active' }] });
  assert.deepEqual(await revisions(name), [PROOF]);
});

test('purge: every revision of the entity counts, because past ones can be erased too', async () => {
  const { name, ids: [first, other] } = await imported('phone 010 old', 'phone 010 elsewhere');
  const second = (await correct(first, 'old', '[2026-01-01] phone 010 new')).observation_id;
  const third = (await correct(second, 'new', '[2026-01-01] address')).observation_id;
  await retract(other, 'elsewhere');
  await refused([second, 'phone 010'], /3 revisions/, purge);             // superseded twice, retracted once, active none
  await refused([third, 'phone 010 new'], new RegExp(`It is in observation ${second}`), purge);
  assert.deepEqual(await purge(second, 'phone 010 new'), { purged: 2, revisions: [
    { revision_no: 2, status: 'superseded' }, { revision_no: 3, status: 'active' }] });
  assert.deepEqual(await purge(other, 'elsewhere'), { purged: 1, revisions: [{ revision_no: 1, status: 'retracted' }] });
  assert.deepEqual(await revisions(name), ['phone 010 old']);
});

test('purge: whole_line tells an older revision from a longer later one', async () => {
  const { name, ids: [first] } = await imported('phone 010');
  await correct(first, 'phone', '[2026-01-01] phone 010 again');
  await refused([first, 'phone 010'], /2 revisions/, purge);
  assert.equal((await purge(first, 'phone 010', true)).purged, 2);
  assert.deepEqual(await revisions(name), []);
  assert.deepEqual(await purge(first, 'phone 010', true), { purged: 0, revisions: [] });   // already gone, as before
});

test('purge: the chain is read under the write lock, so a swap before it cannot redirect the deletion', async () => {
  const { name, ids: [meant, other] } = await imported('erase me', 'keep me');
  const dump = await m.exportGraph();
  const rows = dump.entity_observations.filter(o => [meant, other].includes(o.observation_id));
  const [a, b] = [meant, other].map(id => rows.find(o => o.observation_id === id));
  const place = o => ({ root_id: o.root_id, projection_order: o.projection_order });
  const swapped = {
    entities: dump.entities.filter(e => e.name === name),
    observation_roots: dump.observation_roots.filter(r => r.entity_id === a.entity_id),
    entity_observations: [{ ...a, ...place(b) }, { ...b, ...place(a) }],
  };
  const locked = m.mutateEntityAndInvalidate;
  m.mutateEntityAndInvalidate = function (...args) {      // another session gets the lock first
    delete m.mutateEntityAndInvalidate;
    m.db.prepare('DELETE FROM entities WHERE id = ?').run(a.entity_id);
    for (const [table, list] of Object.entries(swapped)) for (const row of list) {
      const keys = Object.keys(row).filter(k => m.db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(k));
      m.db.prepare(`INSERT INTO ${table} (${keys}) VALUES (${keys.map(() => '?')})`)
        .run(...keys.map(k => (row[k] !== null && typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k])));
    }
    return locked.apply(m, args);
  };
  await purge(meant, 'erase me');
  assert.deepEqual(await revisions(name), ['keep me']);
});

test('old retract and purge calls are refused with the missing argument explained', async () => {
  const { ids: [id] } = await entity('old callers');
  await refused([id], /old_text is required: .* mean to retract/, retract);
  await refused([id], /old_text is required: .* mean to erase/, purge);
  await refused([id, 'reason'], /old_text is required/, (...a) => m.retractObservation(...a));
  await refused([id, 'PURGE'], /old_text is required/, (...a) => m.purgeObservation(...a));

  const c = client(join(dir, 'stdio-2.db'));
  try {
    await c.init();
    const tools = (await c.ask('tools/list')).result.tools;
    for (const [name, required] of [['retractObservation', ['observation_id', 'old_text']], ['purgeObservation', ['observation_id', 'old_text', 'confirm']]]) {
      const { inputSchema } = tools.find(t => t.name === name);
      assert.deepEqual(inputSchema.required, required);
      assert.match(inputSchema.properties.whole_line.description, /entire line, exactly as stored/);
    }
    for (const name of ['restoreObservation', 'approveObservation', 'declineObservation']) {
      assert.ok(!('old_text' in tools.find(t => t.name === name).inputSchema.properties), `${name} takes no old_text`);
    }
    const [made] = value(await c.call('createEntities', { entities: [{ name: 'Old', entityType: 'CONCEPT', observations: ['port 80', 'port 81'] }] }));
    const [one, two] = made.observation_ids;
    const text = async (name, args) => (await c.call(name, args)).result.content[0].text;
    assert.match(await text('retractObservation', { observation_id: one }), /\{observation_id, old_text, reason\}/);
    assert.match(await text('purgeObservation', { observation_id: two, confirm: 'PURGE' }), /\{observation_id, old_text, confirm\}/);
    const gone = value(await c.call('retractObservation', { observation_id: one, old_text: 'port 80' }));
    assert.equal(gone.status, 'retracted');
    assert.match(gone.content, /port 80$/);
    const full = value(await c.call('getObservationHistory', { observation_id: two })).roots[0].revisions[0].content;
    assert.match(await text('retractObservation', { observation_id: two, old_text: 'port 81', whole_line: true }), /not exactly the whole text/);
    assert.equal(value(await c.call('retractObservation', { observation_id: two, old_text: full, whole_line: true })).content, full);
    assert.match(await text('purgeObservation', { observation_id: two, old_text: 'port 81', whole_line: true, confirm: 'PURGE' }), /not exactly the whole text/);
    const erased = await text('purgeObservation', { observation_id: two, old_text: full, whole_line: true, confirm: 'PURGE' });
    assert.deepEqual(JSON.parse(erased), { purged: 1, revisions: [{ revision_no: 1, status: 'retracted' }] });
    assert.ok(!erased.includes('port 81'));
  } finally { await c.end(); }
});
