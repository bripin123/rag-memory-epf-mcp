// Both candidate lists must find the document below the global cut, even at limit 1.
import assert from 'node:assert/strict';
import { makeManager, installControlledEmbedder, axisVec, simulateModelDown } from './helpers/engine-test-db.mjs';
import { client, value } from './helpers/db-client.mjs';

delete process.env.RAG_MEMORY_SEARCH_SUMMARIES;
const { manager: m, dbPath, cleanup } = await makeManager();
try {
  const query = 'zqxscope987';
  const table = new Map([[query, axisVec(1)]]);
  installControlledEmbedder(m, table);
  await m.startReconciliation();
  async function add(id, text, metadata = {}, cosine = 0.95) {
    table.set(text, axisVec(cosine));
    await m.syncDocumentFromFile('/' + id + '.md', id, { content: text, metadata });
  }
  const target = 'set_%/a';
  for (let i = 0; i < 105; i++) await add('setXX/' + i, query + ' ' + i);
  await add(target, query + ' a much longer document with only one lexical match', {}, 0.5);
  const search = (scope, limit = 1, useGraph = false) => m.hybridSearch(query, limit, useGraph, scope);
  const ids = r => r.results.map(x => x.source_id).sort();
  const all = await m.hybridSearch(query, 106, false);
  assert.equal(all.results.length, 106);
  assert.equal(all.results[105].source_id, target);
  assert.deepEqual(await search(undefined, 106), all);
  assert.ok(!('scope' in all));

  const scoped = await search({ documentIds: [target] });
  assert.deepEqual(ids(scoped), [target]);
  assert.equal(scoped.search_mode, 'hybrid');
  assert.equal(scoped.results[0].fts_boost, 1 / 61);
  assert.equal(scoped.results[0].relevance_score, 2 / 61);
  assert.deepEqual(ids(await search({ documentIdPrefix: 'set_%/' }, 10, true)), [target]);
  assert.deepEqual(ids(await search({ documentIdPrefix: 'setXX/', documentIds: [target] })), []);
  assert.deepEqual(ids(await search({ documentIds: ["' OR 1=1 --"] })), []);

  const day = '2024-02-29';
  const scope = { documentIdPrefix: 'meta/', types: ['wiki', 'log'], createdSince: day, createdUntil: day };
  await add('meta/head', '\uFEFF---\r\ntype: "wiki"\r\ncreated: \'2024-02-29\'\r\n---\r\n' + query, {type:'other',date:'2021-01-01'});
  await add('meta/body', query + '\n---\ntype: wiki\ncreated: 2024-02-29\n---');
  await add('meta/open', '---\ntype: wiki\ncreated: 2024-02-29\n' + query);
  await add('meta/bad', '---\ntype: "wiki\ncreated: 2024-02-31\n---\n' + query);
  await add('meta/old', '---\ncreated: 2024-02-28\n---\n' + query, { type:'wiki', date:day });
  await add('meta/new', query, { type:'log', date:'2024-03-01' });
  await add('meta/partial', '---\ntype: log\n---\n' + query, { type:'other', date:day });
  await add('meta/fallback', '---\ntype: other\n' + query, { type:'wiki', date:day });
  await add('meta/nested', '---\nparent:\n  type: wiki\n---\n' + query, {date:day});
  await add('meta/no-date', query, {type:'wiki'});
  await add('meta/other', query, {type:'other',date:day});
  const want = ['meta/fallback', 'meta/head', 'meta/partial'];
  const result = await search(scope, 100);
  assert.deepEqual(ids(result), want);
  assert.equal(result.scope.missing_documents, 5); // count each doc once, after ID filters
  const empty = await search({ ...scope, types: ['none'] });
  assert.deepEqual(ids(empty), []);
  assert.equal(empty.scope.missing_documents, 5);
  assert.deepEqual(ids(await search({ types: ['wiki'], documentIds: ['meta/no-date'] })), ['meta/no-date']);
  assert.deepEqual(ids(await search({ createdSince: day, documentIds: ['meta/new'] })), ['meta/new']);
  for (const [invalid, reason] of [
    [{ documentIds: [] }, /documentIds/], [{ types: [] }, /types/],
    [{ documentIdPrefix: '' }, /documentIdPrefix/], [{ types: [' '] }, /types/],
    [{ createdSince: '2023-02-29' }, /createdSince/], [{ createdSince: day, createdUntil: '2023-12-31' }, /createdUntil/],
    [{ typoes: ['wiki'] }, /typoes/], [{}, /scope/],
  ]) await assert.rejects(search(invalid), reason);

  // A writer can replace the document during query inference.
  await add('race', '---\ntype: wiki\n---\n' + query);
  const pending = m.hybridSearch(query + ' race', 1, false, { types: ['wiki'], documentIds: ['race'] });
  m.db.prepare("UPDATE documents SET content = ? WHERE id = 'race'").run('---\ntype: other\n---\n' + query);
  assert.deepEqual(ids(await pending), []);

  simulateModelDown(m);
  const lexical = await search({ documentIds: [target] });
  assert.equal(lexical.search_mode, 'fts-only');
  assert.deepEqual(ids(lexical), [target]);
  assert.deepEqual(ids(await search(scope, 100)), want);

  const c = client(dbPath);
  try {
    await c.init();
    const listing = (await c.ask('tools/list')).result.tools.find(x => x.name === 'hybridSearch');
    assert.equal(listing.inputSchema.properties.scope.properties.types.items.type, 'string');
    const reply = value(await c.call('hybridSearch', { query, scope, limit: 100 }));
    assert.deepEqual(ids(reply), want);
    assert.equal(reply.scope.missing_documents, 5);
    const bad = await c.call('hybridSearch', {query, scope:{ documentIds: [] }});
    assert.equal(bad.result.isError, true);
    assert.match(bad.result.content[0].text, /documentIds/);
  } finally { await c.end(); }
  console.log('SEARCH-SCOPE OK');
} finally { cleanup(); }
