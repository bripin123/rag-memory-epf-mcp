// Exercise lexical retrieval without a semantic hit masking a lost FTS match.
import assert from 'node:assert/strict';
import { makeManager, installFakeEmbedder, simulateModelDown } from './helpers/engine-test-db.mjs';

const { manager: m, cleanup } = await makeManager();
const { compileFtsLiteralQuery } = await import('../dist/index.js');
try {
  for (const [query, expression] of [
    ['alpha OR beta', '"alpha" OR "OR" OR "beta"'],
    ['compileFtsLiteralQuery', '"compileFtsLiteralQuery"'],
    ['src/a-b_test.ts', '"src/a" OR "b_test.ts"'],
    ['("C++") * NEAR(x)', '"C++" OR "NEAR" OR "x"'],
  ]) assert.equal(compileFtsLiteralQuery(query), expression);

  installFakeEmbedder(m);
  for (const [id, content] of [['spread', '전파 절차'], ['auth', '인증을 진행'], ['cert', '인증서'], ['contract', '계약체결']]) {
    await m.syncDocumentFromFile('/' + id + '.md', id, { content });
  }
  await m.createEntities([{ name: '인증서', entityType: 'CONCEPT', observations: [] }]);
  simulateModelDown(m);
  assert.deepEqual((await m.searchNodes('인증')).entities, []);
  assert.equal((await m.searchNodes('인증서')).entities[0]?.name, '인증서');
  async function hits(q) {
    const r = await m.hybridSearch(q, 10, false);
    assert.equal(r.search_mode, 'fts-only');
    return r.results.map(x => x.source_id).sort();
  }
  assert.deepEqual(await hits('인증취소'), []);
  assert.deepEqual(await hits('계약해지'), []);
  assert.deepEqual(await hits('전파하는'), ['spread']);
  assert.deepEqual(await hits('인증'), ['auth', 'cert']);
  assert.deepEqual(await hits('("인증을"*)'), ['auth', 'cert']);
  assert.equal(compileFtsLiteralQuery('집에'), '"집에"*');
  assert.equal(compileFtsLiteralQuery('전파하는 foo'), '"전파하는"* OR "전파"* OR "foo"');
  console.log('KOREAN-FTS OK');
} finally { cleanup(); }
