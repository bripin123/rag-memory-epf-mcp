import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test, after } from 'node:test';
import { client } from './helpers/db-client.mjs';
import { makeManager, installFakeEmbedder, simulateModelDown } from './helpers/engine-test-db.mjs';
import { getToolDefinition } from '../dist/src/tools/tool-registry.js';

const { manager: m, dir, cleanup } = await makeManager();
after(cleanup);

for (const [name, scope, reason] of [
  ['list', { documentIds: [] }, /documentIds/],
  ['empty', {}, /scope requires at least one filter/],
  ['dates', { createdSince: '2026-12-31', createdUntil: '2026-01-01' }, /createdSince must not exceed createdUntil/],
]) {
  test('invalid scope rejects before first open: ' + name, async () => {
    const path = join(dir, name + '.db');
    const c = client(path);
    try {
      await c.init();
      const { result } = await c.call('hybridSearch', { query: 'x', scope });
      assert.equal(result.isError, true);
      assert.match(result.content[0].text, reason);
      assert.equal(existsSync(path), false, 'invalid request created the DB');
    } finally { await c.end(); }
  });
}

test('published filters expose the input constraints on both surfaces', async () => {
  const c = client(join(dir, 'listing.db'));
  try {
    await c.init();
    const listing = (await c.ask('tools/list')).result.tools.find(t => t.name === 'hybridSearch');
    for (const scope of [listing.inputSchema.properties.scope,
      getToolDefinition('hybridSearch').capability.parameters.properties.scope]) {
      assert.equal(scope.type, 'object');
      assert.equal(scope.minProperties, 1);
      assert.equal(scope.additionalProperties, false);
      const p = scope.properties;
      for (const key of ['documentIds', 'types']) {
        assert.equal(p[key].minItems, 1);
        assert.equal(p[key].items.pattern, '\\S');
      }
      assert.equal(p.documentIdPrefix.pattern, '\\S');
      for (const key of ['createdSince', 'createdUntil']) assert.equal(p[key].format, 'date');
      for (const field of Object.values(p)) assert.ok(field.description && !/parameter$|^Array of /.test(field.description));
    }
  } finally { await c.end(); }
});

test('no matching documents never loads or calls an available embedder', async () => {
  const counter = installFakeEmbedder(m);
  await m.startReconciliation();
  const empty = await m.hybridSearch('fresh', 5, false, { documentIds: ['does/not/exist'] });
  assert.deepEqual(empty.results, []);
  assert.equal(empty.scope.missing_documents, 0);
  assert.equal(empty.search_mode, 'hybrid');
  assert.equal(counter.calls, 0);
  await m.hybridSearch('fresh', 5, false);
  assert.ok(counter.calls > 0);
});

test('invalid and duplicate fields suppress stale metadata only for that key', async () => {
  simulateModelDown(m);
  const day = '2026-06-15';
  const meta = { type: 'wiki', date: '2020-01-01' };
  const add = (id, header, metadata = meta) => m.syncDocumentFromFile('/' + id, id,
    { content: header ? '---\n' + header + '\n---\nfmtest' : 'fmtest', metadata });
  const matches = async (prefix, filters) => {
    const r = await m.hybridSearch('fmtest', 20, false, { documentIdPrefix: prefix, ...filters });
    assert.equal(r.search_mode, 'fts-only');
    assert.equal(r.degradation_reason, 'model_not_ready');
    return [r.results.map(x => x.source_id).sort(), r.scope.missing_documents];
  };
  const wiki = { types: ['wiki'] }, current = { createdSince: day, createdUntil: day };
  await add('fm/dup-type', 'type: wiki\ncreated: ' + day + '\ntype: log');
  await add('fm/dup-date', 'created: ' + day + '\ntype: other\ncreated: ' + meta.date);
  const invalid = ['"wiki', 'null', '""', '[wiki, log]', '', '~'];
  for (const [i, v] of invalid.entries()) {
    await add('bad-type/' + i, 'type:' + (v ? ' ' + v : ''));
    await add('bad-date/' + i, 'created:' + (v ? ' ' + v : ''));
  }
  const old = { createdUntil: meta.date };
  assert.deepEqual([
    await matches('fm/dup-type', wiki), await matches('fm/dup-type', current), await matches('fm/dup-type', old),
    await matches('fm/dup-date', { types: ['other'] }), await matches('fm/dup-date', old),
    await matches('bad-type/', wiki), await matches('bad-date/', old),
  ], [[[], 1], [['fm/dup-type'], 0], [[], 0], [['fm/dup-date'], 0], [[], 1], [[], 6], [[], 6]]);
});

test('trim metadata fields when the header omits them', async () => {
  await m.syncDocumentFromFile('/spaces', 'spaces', {
    content: 'fmtest', metadata: { type: ' wiki ', date: ' 2026-06-15 ' },
  });
  const r = await m.hybridSearch('fmtest', 1, false, {
    documentIds: ['spaces'], types: ['wiki'], createdSince: '2026-06-15',
  });
  assert.deepEqual(r.results.map(x => x.source_id), ['spaces']);
  assert.equal(r.scope.missing_documents, 0);
});
