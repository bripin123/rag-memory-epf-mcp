// T7: stdin can end after the host has sent requests but before their async
// handlers respond. An exit code of zero alone missed both regressions.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';

const file = fileURLToPath(import.meta.url);
const entry = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const init = { id: 1, method: 'initialize', params: {
  protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'stdin-eof', version: '1' } } };
const call = (id, name, args) => ({ id, method: 'tools/call', params: { name, arguments: args } });

async function check(mode, proxy) {
  const dir = mkdtempSync(join(tmpdir(), 'rag-eof-'));
  const path = join(dir, 'test.db');
  const env = { ...process.env, DB_FILE_PATH: path, RAG_MEMORY_EMBEDDINGS: 'off',
    CONSCIOUS_DB_HANDOFF: 'skip', MCP_PROXY_BOOT_IDLE_MS: '0' };
  delete env.RAG_MEMORY_NO_AUTOSTART;
  delete env.MEMORY_DB_PATH;
  const args = mode === 'migration' ? [entry] : [file, 'embed-child'];
  if (proxy) args.unshift(proxy, process.execPath);
  const child = spawn(process.execPath, args, { env });
  const closed = once(child, 'close');
  let out = '', err = '';
  child.stdout.setEncoding('utf8').on('data', s => { out += s; });
  child.stderr.setEncoding('utf8').on('data', s => { err += s; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 20000);
  try {
    const deadline = Date.now() + 15000;
    while (!err.includes('shutdown handlers registered') && Date.now() < deadline && child.exitCode === null) await sleep(10);
    assert.match(err, /shutdown handlers registered/);
    const requests = [init, { method: 'notifications/initialized' },
      call(2, 'createEntities', { entities: [{ name: 'Alice', entityType: 'PERSON', observations: ['keep'] }] })];
    if (mode === 'migration') {
      requests.push(call(3, 'rollbackMigration', { targetVersion: 12 }), call(4, 'runMigrations', {}));
    }
    child.stdin.end(requests.map(r => JSON.stringify({ jsonrpc: '2.0', ...r }) + '\n').join(''));
    const exit = await closed;
    const replies = out.split('\n').filter(Boolean).map(s => JSON.parse(s)).sort((a, b) => a.id - b.id);
    const ids = replies.map(r => r.id);
    const db = new Database(path, { readonly: true });
    try {
      sqliteVec.load(db);
      const version = db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get();
      const vectors = db.prepare('SELECT COUNT(*) FROM entity_embedding_metadata').pluck().get();
      const copies = readdirSync(dir).filter(f => f.includes('.bak'));
      console.log({ mode, proxy: !!proxy, exit, ids, version, vectors, copies,
        errors: err.split('\n').filter(l => l.includes('not open') || l.includes('Tool execution error')) });
      assert.deepEqual(exit, [0, null]);
      assert.deepEqual(ids, mode === 'migration' ? [1, 2, 3, 4] : [1, 2], 'lost response before EOF shutdown');
      assert(replies.every(r => r.result && !r.result.isError), out);
      const payload = i => JSON.parse(replies[i - 1].result.content[0].text);
      assert.equal(payload(2)[0].created, true);
      assert.equal(version, 14);
      assert.equal(db.prepare('SELECT COUNT(*) FROM entities WHERE name=?').pluck().get('Alice'), 1);
      assert.equal(db.prepare('SELECT COUNT(*) FROM entity_observations').pluck().get(), 1);
      if (mode === 'migration') {
        assert.equal(payload(3).currentVersion, 12);
        assert.deepEqual(payload(4).appliedMigrations.map(m => m.version), [13, 14]);
        assert.deepEqual(copies, ['test.db.v12.bak']);
      } else {
        assert.equal(payload(2)[0].embedding_status, 'embedded');
        assert.equal(vectors, 1);
        const hit = db.prepare('SELECT distance FROM entity_embeddings WHERE embedding MATCH ? AND k=1')
          .pluck().get(unit());
        assert.equal(hit, 0);
      }
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    } finally { db.close(); }
    assert.doesNotMatch(err, /database connection is not open|bounded exit/);
    assert.equal(err.match(/Cleaning up\.\.\./g)?.length, 1);
    console.log('PASS', mode, proxy ? 'proxy' : 'direct');
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
    rmSync(dir, { recursive: true, force: true });
  }
}
function unit() {
  const v = new Float32Array(1024);
  v[0] = 1;
  return v;
}
if (process.argv[2] === 'embed-child') {
  const { EmbeddingGate } = await import('../dist/src/embeddingGate.js');
  EmbeddingGate.prototype.embed = async () => { await sleep(150); return unit(); };
  await import('../dist/index.js');
} else {
  // The framework proxy is external to this package. Pass its path to also
  // exercise the real proxy locally. Direct cases always run in npm test.
  for (const proxy of [undefined, ...process.argv.slice(2)]) {
    for (const mode of ['migration', 'embedding']) {
      try { await check(mode, proxy); }
      catch (e) { console.error('FAIL', mode, proxy ? 'proxy' : 'direct', e); process.exitCode = 1; }
    }
  }
}
