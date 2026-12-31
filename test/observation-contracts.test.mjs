// 도구 계약: history 창구 + export/import lifecycle 왕복·충돌.
// spec §6.2 · §6.4 · §8.2b (T16 · T17)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

process.env.RAG_MEMORY_NO_AUTOSTART = '1';
const dir = mkdtempSync(join(tmpdir(), 'rag-obs-contract-'));
process.env.DB_FILE_PATH = join(dir, 'test.db');
const { RAGKnowledgeGraphManager } = await import('../dist/index.js');
// 선택자 부재는 동기 throw 다. manager 래퍼는 async 이므로 순수 함수를 직접 부른다.
const { getObservationHistory } = await import('../dist/src/observations/history.js');
const mgr = new RAGKnowledgeGraphManager();
await mgr.initialize({ skipModel: true });
const db = mgr.db;

// 격리된 엔진 인스턴스. DB_FILE_PATH 는 모듈 로드 시점에 읽히므로
// 새 DB 마다 모듈을 새로 import 해야 한다 (migration 테스트와 같은 관례).
let seq = 0;
async function freshManager() {
  const d = mkdtempSync(join(tmpdir(), 'rag-obs-contract-x-'));
  process.env.DB_FILE_PATH = join(d, 'test.db');
  const { RAGKnowledgeGraphManager: M } = await import(`../dist/index.js?v=${seq++}`);
  const m = new M();
  await m.initialize({ skipModel: true });
  return { m, d };
}

// --- getObservationHistory: 항상 roots 배열, 결정론적 정렬, 전 필드 ---
{
  // sources 를 명시로 넘긴다. addRevision 은 출처를 모르면 source 행을 만들지
  // 않으므로(허위 provenance 금지, ADV5) 기본값에 기대면 sources 단정이 무의미해진다.
  await mgr.createEntities([{
    name: 'Hist', entityType: 'CONCEPT', observations: ['h0', 'h1'],
    sources: [{ source_kind: 'document', source_ref: 'doc-hist' }],
  }]);
  const eid = 'entity_hist';
  const o0 = db.prepare(`SELECT observation_id FROM entity_observations
    WHERE entity_id=? AND projection_order=0`).get(eid).observation_id;
  await mgr.correctObservation({ observation_id: o0, old_text: 'h0', content: 'h0 fixed', change_kind: 'correction', reason: 'typo' });

  const h = await mgr.getObservationHistory({ entity_name: 'Hist' });
  assert.ok(Array.isArray(h.roots), 'history must always return a roots array');
  assert.equal(h.roots.length, 2, 'two roots');
  assert.deepEqual(h.roots.map(r => r.projection_order), [0, 1], 'roots sorted by projection_order');

  const r0 = h.roots[0];
  assert.equal(r0.revisions.length, 2, 'corrected root has 2 revisions');
  assert.deepEqual(r0.revisions.map(v => v.revision_no), [1, 2], 'revisions sorted by revision_no');
  assert.equal(r0.revisions[0].status, 'superseded');
  assert.equal(r0.revisions[1].status, 'active');
  assert.equal(r0.revisions[1].supersedes_id, r0.revisions[0].observation_id);
  for (const k of ['observation_id', 'revision_no', 'content', 'status', 'supersedes_id',
                   'recorded_at', 'superseded_at', 'sources', 'events']) {
    assert.ok(k in r0.revisions[0], `revision field missing: ${k}`);
  }
  assert.ok(r0.revisions[0].sources.length >= 1, 'sources present on the revision that had them');
  assert.ok(r0.revisions.some(v => v.events.some(e => e.event === 'correct')), 'correct event surfaced');

  // 대조군: history 만이 과거 판본을 낸다. 일반 reader 는 active 만 낸다.
  const opened = JSON.stringify(await mgr.openNodes(['Hist']));
  assert.ok(opened.includes('h0 fixed'), 'reader must show the active revision');
  assert.ok(!/\[\d{4}-\d{2}-\d{2}\] h0"/.test(opened), 'reader leaked the superseded revision');

  const one = await mgr.getObservationHistory({ root_id: r0.root_id });
  assert.equal(one.roots.length, 1, 'root_id selector returns exactly one root');
  const byObs = await mgr.getObservationHistory({ observation_id: r0.revisions[0].observation_id });
  assert.equal(byObs.roots.length, 1, 'observation_id selector returns its root');
  assert.equal(byObs.roots[0].root_id, r0.root_id, 'observation_id selector picked the wrong root');
  assert.throws(() => getObservationHistory(db, {}), /requires one of/,
    'no selector must be rejected, not silently return everything');
  console.log('  OK: getObservationHistory');
}

// --- 고르는 조건(status · contains · limit): 관찰이 많은 entity 에서 고칠 판본의 번호만 받는다 ---
{
  await mgr.createEntities([{ name: 'Many', entityType: 'CONCEPT',
    observations: ['Status: one', 'note a', 'Status: two', 'note b', '100% Status_x'] }]);
  const all = await mgr.getObservationHistory({ entity_name: 'Many' });
  assert.deepEqual(Object.keys(all), ['roots'], 'no filter = the response is unchanged');
  const idOf = text => all.roots.flatMap(r => r.revisions).find(v => v.content.endsWith(text)).observation_id;
  await mgr.correctObservation({ observation_id: idOf('Status: one'), old_text: 'Status: one', content: 'Status: one fixed', change_kind: 'world_change', reason: 'later' });
  await mgr.retractObservation({ observation_id: idOf('note b'), old_text: 'note b', reason: 'gone' });
  // 'Status: one' 은 배열에서 앞자리지만 고친 판본은 나중에 적혔다 = 자리 순서가 아니라 적힌 순서로 고르는지 가른다
  const texts = h => h.roots.map(r => r.revisions.map(v => v.content.replace(/^\[[^\]]*\] /, '')));
  const get = sel => mgr.getObservationHistory({ entity_name: 'Many', ...sel });

  const status = await get({ status: 'active', contains: 'Status:' });
  assert.deepEqual(texts(status), [['Status: one fixed'], ['Status: two']], 'only matching revisions, projection order');
  assert.equal(status.matched_roots, 2);
  const latest = await get({ status: 'active', contains: 'Status:', limit: 1 });
  assert.deepEqual(texts(latest), [['Status: one fixed']], 'limit keeps the most recently recorded');
  assert.equal(latest.matched_roots, 2, 'the caller can see that something was cut');
  await mgr.correctObservation({ observation_id: latest.roots[0].revisions[0].observation_id, old_text: 'one fixed', content: 'Status: one again', change_kind: 'world_change', reason: 'usable id' });

  assert.deepEqual(texts(await get({ status: 'retracted' })), [['note b']]);
  assert.deepEqual(texts(await get({ status: 'superseded', contains: 'fixed' })), [['Status: one fixed']]);
  assert.equal((await get({ limit: 2 })).roots.length, 2);
  assert.deepEqual(texts(await get({ contains: '%' })), [['100% Status_x']], '% is a plain character');
  assert.deepEqual(texts(await get({ contains: 'status:' })), [], 'case-sensitive');
  assert.deepEqual(await get({ contains: 'no such text' }), { roots: [], matched_roots: 0 });

  const rid = all.roots[0].root_id;
  const old = await mgr.getObservationHistory({ root_id: rid, status: 'superseded' });
  assert.deepEqual(texts(old), [['Status: one', 'Status: one fixed']], 'filters also work with root_id');
  const last = (await mgr.getObservationHistory({ root_id: rid })).roots[0].revisions;
  assert.equal(last.length, 3, 'the full history is still there without filters');

  for (const bad of [{ limit: 0 }, { limit: 1.5 }, { limit: -1 }, { contains: '' }, { status: 'gone' }]) {
    assert.throws(() => getObservationHistory(db, { entity_name: 'Many', ...bad }), /status|contains|limit/,
      `must reject ${JSON.stringify(bad)}`);
  }
  assert.throws(() => getObservationHistory(db, { status: 'active' }), /requires one of/, 'a filter is not a selector');
  const byId = await mgr.getObservationHistory({ observation_id: last[0].observation_id, status: 'active' });
  assert.deepEqual(texts(byId), [['Status: one again']], 'filters also work with observation_id');

  // 「최근」은 옮겨 담은 뒤에도, 시각 표기가 섞여도 같은 것이어야 한다(rowid · 글자 비교로 고르면 달라진다)
  await mgr.createEntities([{ name: 'Tie', entityType: 'CONCEPT', observations: Array.from({ length: 20 }, (_, i) => `tie${i}`) },
    { name: 'Zone', entityType: 'CONCEPT', observations: ['later', 'earlier', 'plain'] }]);
  const dump = await mgr.exportGraph();
  const stamp = { later: '2026-12-31T02:00:00Z', earlier: '2026-12-31T10:00:00+09:00', plain: '2026-12-31 01:30:00' };
  dump.entity_observations = dump.entity_observations.map(o => {
    if (o.entity_id === 'entity_tie') return { ...o, recorded_at: '2026-12-30T00:00:00.000Z' };
    const word = Object.keys(stamp).find(w => o.entity_id === 'entity_zone' && o.content.endsWith(w));
    return word ? { ...o, recorded_at: stamp[word] } : o;
  }).reverse();
  const { m: moved, d: movedDir } = await freshManager();
  await moved.importGraph(dump);
  const newest = async (name, limit) => texts(await moved.getObservationHistory({ entity_name: name, limit })).flat();
  assert.deepEqual(await newest('Tie', 2), ['tie18', 'tie19'], 'same time = the later place in the array, also after an import');
  assert.deepEqual(await newest('Zone', 1), ['later'], '10:00+09:00 is earlier than 02:00Z');
  assert.deepEqual(await newest('Zone', 2), ['later', 'plain'], 'a time without a zone is read as UTC');
  moved.db.close(); rmSync(movedDir, { recursive: true, force: true });
  console.log('  OK: getObservationHistory filters');
}

// --- T16: lifecycle round-trip. 2판본 체인 + 복수 source/event + 역순 입력 ---
{
  await mgr.createEntities([{ name: 'RT', entityType: 'CONCEPT', observations: ['rt-v1'] }]);
  const eid = 'entity_rt';
  const o1 = db.prepare(`SELECT observation_id FROM entity_observations WHERE entity_id=?`).get(eid).observation_id;
  await mgr.correctObservation({ observation_id: o1, old_text: 'rt-v1', content: 'rt-v2', change_kind: 'correction', reason: 'round trip' });
  await mgr.addObservations([{ entityName: 'RT', contents: ['rt-second'],
    sources: [{ source_kind: 'document', source_ref: 'd1' }, { source_kind: 'decision', source_ref: 'D42' }] }]);

  const dump = await mgr.exportGraph();
  for (const k of ['observation_roots', 'entity_observations', 'observation_sources', 'observation_events']) {
    assert.ok(Array.isArray(dump[k]), `T16: export missing ${k}`);
    assert.ok(dump[k].length > 0, `T16: export ${k} empty`);
  }

  // 역순으로 뒤집어 import 해도 성공해야 한다 (importer 가 재정렬한다)
  const reversed = { ...dump, entity_observations: [...dump.entity_observations].reverse() };

  const { m: mgr2, d: dir2 } = await freshManager();
  await mgr2.importGraph(reversed);
  const db2 = mgr2.db;

  const cmp = (t, order) =>
    JSON.stringify(db2.prepare(`SELECT * FROM ${t} ORDER BY ${order}`).all()) ===
    JSON.stringify(db.prepare(`SELECT * FROM ${t} ORDER BY ${order}`).all());
  assert.ok(cmp('observation_roots', 'root_id'), 'T16: roots differ after round-trip');
  assert.ok(cmp('entity_observations', 'observation_id'), 'T16: revisions differ');
  assert.ok(cmp('observation_sources', 'observation_id, source_kind, source_ref'), 'T16: sources differ');
  assert.ok(cmp('observation_events', 'event_id'), 'T16: events differ');
  // projection 도 재합성돼야 한다 (lifecycle 행만 맞고 배열이 빈 채로 통과하면 안 된다)
  const projRt = db2.prepare(`SELECT observations FROM entities WHERE id='entity_rt'`).get().observations;
  assert.equal(projRt, db.prepare(`SELECT observations FROM entities WHERE id='entity_rt'`).get().observations,
    'T16: projection not rebuilt after import');
  assert.ok(projRt.includes('rt-v2'), 'T16: projection must hold the active revision');

  mgr2.cleanup?.();
  rmSync(dir2, { recursive: true, force: true });
  process.env.DB_FILE_PATH = join(dir, 'test.db');
  console.log('  OK: T16 lifecycle round-trip (reversed input)');
}

// --- T17: 충돌 매개변수화. 비-key 필드를 하나씩 바꿔 abort 를 확인한다. ---
{
  const dump = await mgr.exportGraph();
  const mk = async (mutate) => {
    const { m, d } = await freshManager();
    await m.importGraph(dump);                     // 1차: 정상
    const before = m.db.prepare(`SELECT COUNT(*) c FROM entity_observations`).get().c;
    const beforeEnt = m.db.prepare(`SELECT COUNT(*) c FROM entities`).get().c;
    const mutated = mutate(JSON.parse(JSON.stringify(dump)));
    let threw = null;
    try { await m.importGraph(mutated); } catch (e) { threw = String(e.message); }
    const after = m.db.prepare(`SELECT COUNT(*) c FROM entity_observations`).get().c;
    const afterEnt = m.db.prepare(`SELECT COUNT(*) c FROM entities`).get().c;
    m.cleanup?.(); rmSync(d, { recursive: true, force: true });
    return { threw, mutated0: before === after, entities0: beforeEnt === afterEnt };
  };

  // projection_order 는 충돌 필드가 아니다 — merge 가 배열 위치를 target 기준으로
  // 재배정하므로 **target-local** 속성이다. 이걸 충돌로 보면 remap 된 dump 의 동일
  // 재수입이 실패한다(계약 변경, advisor beta r3 발견 3). 나머지는 그대로 abort 다.
  const revFields = ['root_id', 'entity_id', 'revision_no', 'content',
                     'status', 'supersedes_id', 'recorded_at', 'superseded_at'];
  for (const f of revFields) {
    const r = await mk(d => {
      d.entity_observations[0][f] =
        typeof d.entity_observations[0][f] === 'number' ? 999 : 'MUTATED';
      return d;
    });
    assert.ok(r.threw, `T17: revision field '${f}' mismatch not rejected`);
    assert.match(r.threw, /import conflict|differs/i, `T17: unclear error for '${f}'`);
    assert.ok(r.mutated0, `T17: mutation applied despite abort for '${f}'`);
  }
  for (const f of ['entity_id', 'created_at']) {
    const r = await mk(d => {
      d.observation_roots[0][f] =
        typeof d.observation_roots[0][f] === 'number' ? 999 : 'MUTATED';
      return d;
    });
    assert.ok(r.threw, `T17: root field '${f}' mismatch not rejected`);
    assert.match(r.threw, /import conflict|differs/i, `T17: unclear error for root '${f}'`);
  }
  // projection_order 는 local 이므로 **수용**된다 — 그리고 아무것도 바꾸지 않는다.
  // (거부하면 remap 된 dump 를 다시 넣을 수 없다)
  for (const table of ['observation_roots', 'entity_observations']) {
    const r = await mk(d => { d[table][0].projection_order = 999; return d; });
    assert.ok(!r.threw,
      `T17: ${table}.projection_order must be treated as target-local, got: ${r.threw}`);
    assert.ok(r.mutated0, `T17: ${table}.projection_order re-import changed the revision set`);
  }
  // 동일 = skip
  const same = await mk(d => d);
  assert.ok(!same.threw, `T17: identical re-import must skip, not abort (${same.threw})`);

  // --- T17b: abort 는 0 mutation 이다. entity 삽입도 같은 트랜잭션 안이어야 한다. ---
  // 이 대조군이 없으면 "lifecycle 행만 롤백되고 새 entity·document 는 남는" 구현이
  // T17 을 전부 통과한다 (revision count 만 재기 때문).
  const ghost = await mk(d => {
    d.entities.push({ id: 'entity_ghost_t17b', name: 'GhostT17b',
                      entityType: 'CONCEPT', observations: [], metadata: {} });
    d.entity_observations[0].content = 'MUTATED';
    return d;
  });
  assert.ok(ghost.threw, 'T17b: conflicting import did not abort');
  assert.ok(ghost.mutated0, 'T17b: revisions changed despite abort');
  assert.ok(ghost.entities0,
    'T17b: a new entity survived an aborted import — entity insertion is outside the transaction');

  process.env.DB_FILE_PATH = join(dir, 'test.db');
  console.log('  OK: T17 import conflict parameterized (+T17b whole-import atomicity)');
}

// --- MCP 왕복: validateToolArgs -> dispatch -> manager 가 lifecycle 을 보존하는가 ---
// 위의 T16/T17 은 manager.importGraph() 를 직접 부르므로 MCP 검증 층을 우회한다.
// 그 사각에서 실제 P0 이 살아 있었다: importGraph 스키마에 lifecycle 4배열이 없어
// z.object().parse() 가 조용히 버리고, 완전한 dump 가 legacy 관찰로 재생성됐다
// (advisor beta 발견 1). 이제 검증 층을 통과시켜 대조한다.
{
  const { validateToolArgs } = await import('../dist/src/tools/tool-registry.js');

  const dump = await mgr.exportGraph();
  const validated = validateToolArgs('importGraph', { data: dump, merge: true });
  for (const k of ['observation_roots', 'entity_observations', 'observation_sources', 'observation_events']) {
    assert.ok(Array.isArray(validated.data[k]),
      `MCP validation dropped ${k} — a full dump cannot survive the tool boundary`);
    assert.equal(validated.data[k].length, dump[k].length, `MCP validation truncated ${k}`);
  }

  // 그리고 그 검증된 인자로 실제 import 하면 history 가 남는가
  const { m: m2, d: d2 } = await freshManager();
  await m2.importGraph(validated.data, { merge: validated.merge !== false });
  const revs = m2.db.prepare(`SELECT COUNT(*) c FROM entity_observations`).get().c;
  const supers = m2.db.prepare(`SELECT COUNT(*) c FROM entity_observations WHERE status='superseded'`).get().c;
  const legacy = m2.db.prepare(
    `SELECT COUNT(*) c FROM observation_sources WHERE source_ref='legacy-export'`).get().c;
  assert.equal(revs, dump.entity_observations.length, 'MCP round-trip lost revisions');
  assert.ok(supers >= 1, 'MCP round-trip lost the superseded revision (history flattened)');
  assert.equal(legacy, 0, 'MCP round-trip re-created observations as legacy imports');
  m2.cleanup?.();
  rmSync(d2, { recursive: true, force: true });
  process.env.DB_FILE_PATH = join(dir, 'test.db');
  console.log('  OK: MCP round-trip preserves lifecycle (validateToolArgs -> manager)');
}

// --- 구 형식 dump 는 event='import' 로 승격된다 (spec §6.4) ---
{
  const { m, d } = await freshManager();
  await m.importGraph({ entities: [{ id: 'entity_legacy', name: 'Legacy',
    entityType: 'CONCEPT', observations: ['legacy fact'] }] });
  const ev = m.db.prepare(`SELECT event, actor FROM observation_events`).all();
  assert.equal(ev.length, 1, 'legacy import must record exactly one event');
  assert.equal(ev[0].event, 'import',
    `legacy import recorded event='${ev[0].event}' — history would claim a human added it now`);
  assert.equal(ev[0].actor, 'import');
  m.cleanup?.();
  rmSync(d, { recursive: true, force: true });
  process.env.DB_FILE_PATH = join(dir, 'test.db');
  console.log('  OK: legacy import records event=import');
}

// --- import 는 파생 상태를 무효화한다 (비어 있지 않은 target + KG chunk) ---
// 앞의 왕복 테스트는 전부 **빈 새 DB** 로 import 한다. 그래서 "이미 있는 entity 를
// 덮어쓸 때 옛 벡터·옛 KG chunk 가 남는다"는 P0 을 전부 통과시켰다
// (advisor beta 발견 2, hybridSearch 로 실측). 여기서는 target 을 채워서 대조한다.
for (const merge of [true, false]) {
  const STALE = 'zzstaleimportzz';
  const { m, d } = await freshManager();
  await m.createEntities([{ name: 'ImportTarget', entityType: 'CONCEPT',
                           observations: [`old fact ${STALE}`] }]);
  // KG chunk 는 dormant 경로라 자연 발생하지 않는다 — 명시로 만든다.
  await m.generateKnowledgeGraphChunks();
  const idb = m.db;
  const chunksBefore = idb.prepare(
    `SELECT COUNT(*) c FROM chunk_metadata WHERE chunk_type='entity' AND entity_id='entity_importtarget'`).get().c;
  assert.ok(chunksBefore > 0, 'positive control: no entity chunk was created, the oracle proves nothing');
  assert.ok(idb.prepare(`SELECT COUNT(*) c FROM chunk_metadata WHERE text LIKE '%'||?||'%'`)
    .get(STALE).c > 0, 'positive control: the stale token is not in any chunk');
  // 임베딩 metadata 를 심어 벡터 무효화 여부를 관찰 가능하게 만든다
  idb.prepare(`INSERT OR REPLACE INTO entity_embedding_metadata (entity_id, embedding_text)
               VALUES ('entity_importtarget', ?)`).run(`old fact ${STALE}`);

  // 같은 entity 를 다른 내용으로 가진 dump
  const { m: src, d: sd } = await freshManager();
  await src.createEntities([{ name: 'ImportTarget', entityType: 'CONCEPT', observations: ['fresh only'] }]);
  const freshDump = await src.exportGraph();
  src.cleanup?.(); rmSync(sd, { recursive: true, force: true });

  await m.importGraph(freshDump, { merge });

  const proj = JSON.parse(idb.prepare(
    `SELECT observations FROM entities WHERE id='entity_importtarget'`).get().observations);
  assert.ok(proj.some(o => o.includes('fresh only')), `merge=${merge}: projection not updated`);
  if (merge) {
    // merge 는 더하기다: 들어온 관찰은 **다른** 논리 관찰이므로 배열 끝에 붙고
    // 기존 관찰은 살아 있어야 한다. 같은 배열 위치를 요구하는 슬롯 충돌은
    // 순번 재배정으로 해결한다(옛것을 덮으면 merge 가 아니라 replace 다).
    assert.ok(proj.some(o => o.includes(STALE)),
      'merge=true dropped an existing observation — that is replace semantics, not merge');
    assert.equal(proj.length, 2, `merge=true: expected both observations, got ${JSON.stringify(proj)}`);
    const orders = idb.prepare(
      `SELECT projection_order FROM observation_roots WHERE entity_id='entity_importtarget'
       ORDER BY projection_order`).all().map(r => r.projection_order);
    assert.deepEqual(orders, [0, 1], `merge=true: projection_order not reallocated: ${orders}`);
    // root 와 revision 의 순번이 어긋나면 trg_obs_matches_root 가 잡아야 한다 — 어긋남 0 확인
    assert.equal(idb.prepare(
      `SELECT COUNT(*) c FROM entity_observations o JOIN observation_roots r USING(root_id)
       WHERE o.projection_order <> r.projection_order`).get().c, 0,
      'merge=true: revision projection_order drifted from its root');
  } else {
    assert.ok(!proj.some(o => o.includes(STALE)),
      'merge=false: the cleared observation came back');
    assert.equal(proj.length, 1, `merge=false: expected only the imported observation`);
  }

  const staleChunks = idb.prepare(
    `SELECT COUNT(*) c FROM chunk_metadata WHERE text LIKE '%'||?||'%'`).get(STALE).c;
  assert.equal(staleChunks, 0,
    `merge=${merge}: a stale KG chunk survived the import and stays searchable`);
  const staleMeta = idb.prepare(
    `SELECT COUNT(*) c FROM entity_embedding_metadata WHERE entity_id='entity_importtarget'`).get().c;
  assert.equal(staleMeta, 0,
    `merge=${merge}: the entity vector was not invalidated, so search keeps the old embedding`);

  m.cleanup?.();
  rmSync(d, { recursive: true, force: true });
  process.env.DB_FILE_PATH = join(dir, 'test.db');
}
console.log('  OK: import invalidates derived state (merge true/false, non-empty target)');

// --- lifecycle-only import (entities 없이 lifecycle 배열만) ---
// lifecycle import 는 observation_roots 만 있으면 활성화되지만, 앞의 대조군은 전부
// full dump 를 쓴다. 그 사각에서 revision 은 들어가는데 projection 이 갱신되지 않아
// 새 사실이 reader 에 안 보이고 옛 벡터가 남았다(advisor beta r3 발견 2, 실행 재현).
{
  const { m, d } = await freshManager();
  await m.createEntities([{ name: 'LifeOnly', entityType: 'CONCEPT', observations: ['old fact'] }]);
  const ldb = m.db;
  ldb.prepare(`INSERT OR REPLACE INTO entity_embedding_metadata (entity_id, embedding_text)
               VALUES ('entity_lifeonly', 'old fact')`).run();

  // 같은 entity 의 새 관찰을 lifecycle 행으로만 보낸다 (entities 배열 없음)
  const { m: src, d: sd } = await freshManager();
  await src.createEntities([{ name: 'LifeOnly', entityType: 'CONCEPT', observations: ['brand new'] }]);
  const full = await src.exportGraph();
  src.cleanup?.(); rmSync(sd, { recursive: true, force: true });
  const lifecycleOnly = {
    observation_roots: full.observation_roots,
    entity_observations: full.entity_observations,
    observation_sources: full.observation_sources,
    observation_events: full.observation_events,
  };

  await m.importGraph(lifecycleOnly);
  const proj = JSON.parse(ldb.prepare(
    `SELECT observations FROM entities WHERE id='entity_lifeonly'`).get().observations);
  assert.ok(proj.some(o => o.includes('brand new')),
    'lifecycle-only import inserted revisions but never rebuilt the projection — readers cannot see it');
  assert.equal(ldb.prepare(
    `SELECT COUNT(*) c FROM entity_embedding_metadata WHERE entity_id='entity_lifeonly'`).get().c, 0,
    'lifecycle-only import left the old vector in place');
  m.cleanup?.();
  rmSync(d, { recursive: true, force: true });
  process.env.DB_FILE_PATH = join(dir, 'test.db');
  console.log('  OK: lifecycle-only import rebuilds projection and invalidates vectors');
}

// --- remap 은 재수입 가능하고 결정론적이다 ---
{
  // 같은 dump 를 두 번 넣어도 두 번째가 conflict 로 죽지 않는다
  const { m, d } = await freshManager();
  await m.createEntities([{ name: 'Remap', entityType: 'CONCEPT', observations: ['local'] }]);
  const { m: src, d: sd } = await freshManager();
  await src.createEntities([{ name: 'Remap', entityType: 'CONCEPT', observations: ['incoming'] }]);
  const dump = await src.exportGraph();
  src.cleanup?.(); rmSync(sd, { recursive: true, force: true });

  const first = await m.importGraph(dump);
  const after1 = JSON.parse(m.db.prepare(
    `SELECT observations FROM entities WHERE id='entity_remap'`).get().observations);
  assert.equal(first.observation_order_remap.length, 1, 'remap not reported in the response');
  assert.deepEqual(
    { from: first.observation_order_remap[0].from, to: first.observation_order_remap[0].to },
    { from: 0, to: 1 }, 'remap report has the wrong mapping');

  await m.importGraph(dump);            // 두 번째 = 재수입, 죽어서는 안 된다
  const after2 = JSON.parse(m.db.prepare(
    `SELECT observations FROM entities WHERE id='entity_remap'`).get().observations);
  assert.deepEqual(after2, after1, 'a second import of the same dump changed the result');
  m.cleanup?.(); rmSync(d, { recursive: true, force: true });

  // 입력 배열 순서를 뒤집어도 결과 순서가 같다
  const build = async (reverse) => {
    const { m: t, d: td } = await freshManager();
    await t.createEntities([{ name: 'Remap', entityType: 'CONCEPT', observations: ['local'] }]);
    const { m: s2, d: sd2 } = await freshManager();
    await s2.createEntities([{ name: 'Remap', entityType: 'CONCEPT', observations: ['A', 'B'] }]);
    const dp = await s2.exportGraph();
    s2.cleanup?.(); rmSync(sd2, { recursive: true, force: true });
    const input = reverse
      ? { ...dp, observation_roots: [...dp.observation_roots].reverse(),
                 entity_observations: [...dp.entity_observations].reverse() }
      : dp;
    await t.importGraph(input);
    const out = JSON.parse(t.db.prepare(
      `SELECT observations FROM entities WHERE id='entity_remap'`).get().observations);
    t.cleanup?.(); rmSync(td, { recursive: true, force: true });
    return out;
  };
  const normal = await build(false);
  const reversed = await build(true);
  assert.deepEqual(reversed, normal,
    `remap depends on input array order: ${JSON.stringify(normal)} vs ${JSON.stringify(reversed)}`);
  process.env.DB_FILE_PATH = join(dir, 'test.db');
  console.log('  OK: remap is re-importable and order-independent');
}

// --- 지원하지 않는 dump 키는 거부한다 (조용히 버리지 않는다) ---
{
  const { validateToolArgs } = await import('../dist/src/tools/tool-registry.js');
  const dump = await mgr.exportGraph();
  // metadata 는 정상 키다
  assert.ok(validateToolArgs('importGraph', { data: dump }).data.metadata,
    'exportGraph metadata must survive validation');
  // 모르는 테이블은 크게 실패해야 한다 — strip 이든 passthrough 든 결국 조용히 사라진다
  assert.throws(() => validateToolArgs('importGraph',
    { data: { ...dump, future_table: [{ x: 1 }] } }), /unrecognized|unknown/i,
    'an unsupported dump table must be rejected, not silently dropped');
  console.log('  OK: unsupported dump keys rejected');
}

// --- writer 도 MCP 층을 통과해야 provenance 가 살아남는다 ---
// importGraph 의 P0 은 "스키마에 필드가 없어 validateToolArgs 가 조용히 버린다"였고,
// 그 사각은 manager 를 직접 부르는 테스트로는 절대 보이지 않는다. addObservations·
// createEntities 의 sources/status 도 같은 경로를 지나므로 같은 방식으로 대조한다.
{
  const { validateToolArgs } = await import('../dist/src/tools/tool-registry.js');
  const { m, d } = await freshManager();

  const createArgs = validateToolArgs('createEntities', {
    entities: [{ name: 'McpProv', entityType: 'CONCEPT', observations: ['from a doc'],
                 status: 'provisional',
                 sources: [{ source_kind: 'document', source_ref: 'doc-mcp', source_hash: 'abc' }] }],
  });
  const e0 = createArgs.entities[0];
  assert.equal(e0.status, 'provisional', 'MCP validation dropped createEntities.status');
  assert.equal(e0.sources?.length, 1, 'MCP validation dropped createEntities.sources');
  assert.equal(e0.sources[0].source_hash, 'abc', 'MCP validation dropped source_hash');

  await m.createEntities(createArgs.entities);
  const mdb = m.db;
  const rev = mdb.prepare(
    `SELECT observation_id, status FROM entity_observations WHERE entity_id='entity_mcpprov'`).get();
  assert.equal(rev.status, 'provisional', 'status did not reach the engine through MCP');
  assert.equal(mdb.prepare(
    `SELECT COUNT(*) c FROM observation_sources WHERE observation_id=?`).get(rev.observation_id).c, 1,
    'provenance did not reach the engine through MCP');
  // provisional 이므로 검색에 안 보인다
  assert.ok(!JSON.stringify(await m.openNodes(['McpProv'])).includes('from a doc'),
    'a provisional observation is visible to readers');

  const addArgs = validateToolArgs('addObservations', {
    observations: [{ entityName: 'McpProv', contents: ['second'],
                     sources: [{ source_kind: 'decision', source_ref: 'D99' }] }],
  });
  assert.equal(addArgs.observations[0].sources?.length, 1,
    'MCP validation dropped addObservations.sources');
  const added = await m.addObservations(addArgs.observations);
  assert.equal(mdb.prepare(`SELECT COUNT(*) c FROM observation_sources WHERE observation_id=?`)
    .get(added[0].observation_ids[0]).c, 1, 'addObservations provenance lost through MCP');

  // approve 하면 보인다 (전이도 MCP 인자로 통과)
  const appArgs = validateToolArgs('approveObservation',
    { observation_id: rev.observation_id, reason: 'verified' });
  await m.approveObservation(appArgs.observation_id, appArgs.reason);
  assert.ok(JSON.stringify(await m.openNodes(['McpProv'])).includes('from a doc'),
    'approve did not make the observation visible');

  m.cleanup?.();
  rmSync(d, { recursive: true, force: true });
  process.env.DB_FILE_PATH = join(dir, 'test.db');
  console.log('  OK: writer provenance/status survive the MCP boundary');
}

// --- 계약: 알 수 없는 인자 거부 + history 선택자 정확히 하나 ---
{
  const { validateToolArgs } = await import('../dist/src/tools/tool-registry.js');

  // v3.6 의 index 기반 지정이 조용히 무시되면 호출자는 엉뚱한 revision 이
  // 처리됐다는 사실을 모른다 (spec T6, advisor beta 발견 4-1)
  assert.throws(() => validateToolArgs('retractObservation', { observation_id: 'x', old_text: 'y', index: 0 }),
    /unrecognized|unknown/i, 'old index field must be rejected, not stripped');
  assert.throws(() => validateToolArgs('correctObservation',
    { observation_id: 'x', old_text: 'z', content: 'y', observation_index: 0 }),
    /unrecognized|unknown/i, 'old observation_index must be rejected');
  // 정상 인자는 통과한다 (strict 가 정상 경로를 막지 않는다)
  assert.deepEqual(validateToolArgs('retractObservation', { observation_id: 'x', old_text: 'y' }),
    { observation_id: 'x', old_text: 'y' }, 'strict must not reject a valid call');

  assert.throws(() => getObservationHistory(db, { entity_name: 'Hist', root_id: 'missing' }),
    /exactly one selector/i,
    'two selectors must be rejected — precedence silently answers a different question');
  assert.throws(() => getObservationHistory(db, {}), /requires one of/);
  console.log('  OK: strict tool args + history one-of');
}

mgr.cleanup?.();
rmSync(dir, { recursive: true, force: true });
console.log('observation-contracts: ALL OK');
