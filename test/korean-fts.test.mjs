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
  for (const [id, content] of [
    ['wrong', '이유 이름 이동 이해 이관 이번 이전 이후'], ['cfg', '설정 변경 방법'],
    ['api', 'API 명세 문서'], ['client', 'APIClient 구현'],
    ['percent', '달성률 100% 달성'], ['thousand', '총 1000 건 처리'],
    ['path', '한글/bar 경로'], ['barcode', '한글/barcode 설명'],
    ['stems', '한국 시스템 로컬 기본 고객 화면'],
    ['number', '항목 1 설명서'], ['option', '옵션 a 설명서'],
    ['butterfly', '가 나비 날개'], ['many', '사용 사건 가방'],
  ]) await m.syncDocumentFromFile('/' + id + '.md', id, { content });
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
  const wrapped = ['`전파하는`', '<전파하는>', '전파하는~', '전파하는=', '전파하는+', '👉전파하는✅'];
  const separated = ['가,나', '가.나', '가_나', '가+나', '가/사'];
  const cases = [
    ['→이 설정', ['cfg']], ['1.이', []], ['a/의', []],
    ['😀가', ['butterfly']], // standalone 가 in 가 나비, never 가방
    ...['+사', '=사', '`사', '→이', '~이', ...separated].map(q => [q, []]),
    ...wrapped.map(q => [q, ['spread']]),
    ['전파하는'.normalize('NFD'), ['spread']], ['전파'.normalize('NFD'), ['spread']],
    ['이 설정', ['cfg']], ['API의', ['api']], ['100%가', ['percent']], ['한글/bar', ['path']],
    ['전파하는?', ['spread']], ['「전파하는」', ['spread']], ['인증을,', ['auth', 'cert']],
    ...['한국에서는', '시스템에서도', '로컬에서만', '기본으로는', '고객에게는', '화면까지는']
      .map(q => [q, ['stems']]),
  ];
  const mismatches = [];
  for (const [q, expected] of cases) {
    const actual = await hits(q);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) mismatches.push({ q, actual, expected });
  }
  const expressions = [
    ['+사', '"사"'], ['=사', '"사"'], ['`사', '"사"'], ['→이', '"이"'], ['~이', '"이"'], ['😀가', '"가"'],
    ...wrapped.map(q => [q, '"전파하는"* OR "전파"*']),
    ...separated.map(q => [q, `"${q}"`]),
    ['1.이', '"1.이"'], ['a/의', '"a/의"'], ['전파·이', '"전파·이" OR "전파"*'],
    ['v2.가', '"v2.가" OR "v2"'], ['100%가', '"100%가" OR "100"'],
    ['전파를/인증을', '"전파를/인증을"* OR "전파를/인증"*'],
    ['`C++`', '"`C++`"'], ['A가', '"A가"*'], ['2차', '"2차"*'],
  ];
  for (const [q, expected] of expressions) {
    const actual = compileFtsLiteralQuery(q);
    if (actual !== expected) mismatches.push({ q, actual, expected });
  }
  assert.deepEqual(mismatches, []);
  for (const q of ['이', '한', '전', '사', '가', '수', '것', '가.']) {
    assert.equal(compileFtsLiteralQuery(q), `"${q[0]}"`);
  }
  assert.equal(compileFtsLiteralQuery('API의'), '"API의"* OR "API"');
  assert.equal(compileFtsLiteralQuery('cafe\u0301'), '"cafe\u0301"');
  const nfd = '전파하는'.normalize('NFD');
  assert.equal(compileFtsLiteralQuery(nfd, 'entities'), `"${nfd}"`);
  console.log('KOREAN-FTS OK');
} finally { cleanup(); }
