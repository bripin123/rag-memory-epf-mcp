// T7 R2. A host can replace a failed process and still show a working tool list.
// Count the original children and actual migration bodies, including rolled-back attempts.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { MigrationManager } from '../dist/src/migrations/migration-manager.js';
import { migrations } from '../dist/src/migrations/migrations.js';

const versions = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14];
const file = fileURLToPath(import.meta.url);
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

async function engine(mode, count, slot) {
  const path = process.env.DB_FILE_PATH;
  if (mode === 'same-list') {
    // Stop after reading the execution list, not the earlier backup preflight list.
    const run = MigrationManager.prototype.runMigrations;
    MigrationManager.prototype.runMigrations = function (...args) {
      const pending = this.getPendingMigrations.bind(this);
      this.getPendingMigrations = () => {
        const list = pending();
        assert.deepEqual(list.map(m => m.version), versions);
        writeFileSync(path + '.ready-' + slot, 'ready');
        const end = Date.now() + 15000;
        for (let i = 0; i < count; i++) {
          while (!existsSync(path + '.ready-' + i)) {
            assert(Date.now() < end, 'peer did not read pending list');
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
          }
        }
        console.error('R2 shared list');
        return list;
      };
      return run.apply(this, args);
    };
  }
  for (const step of migrations) {
    const up = step.up;
    step.up = db => {
      console.error('R2 applying ' + step.version);
      // Widen the gap after a deferred reader checks v1 but before it writes.
      // Reserving the writer before that read must exclude all peers here.
      if (mode === 'same-list' && step.version === 1) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      }
      return up(db);
    };
  }
  if (mode === 'wal' || mode === 'recovery') {
    // Hold a real rollback-journal lock until the event loop gets a turn. A
    // synchronous SQLite wait or synchronous retry loop cannot release it.
    let first = true;
    const pragma = Database.prototype.pragma;
    Database.prototype.pragma = function (sql, ...args) {
      if (/^journal_mode\s*=\s*WAL$/i.test(sql)) {
        if (first) {
          first = false;
          // A real three-way boot returned this extended code while SQLite
          // prepared the pragma. Replay it once independent of scheduling.
          if (mode === 'recovery') throw new Database.SqliteError('database is locked', 'SQLITE_BUSY_RECOVERY');
          const lock = new Database(path);
          lock.exec('BEGIN EXCLUSIVE');
          setTimeout(() => { lock.exec('ROLLBACK'); lock.close(); }, 100);
        }
        try { return pragma.call(this, sql, ...args); }
        catch (e) { console.error('R2 WAL ' + e.code); throw e; }
      }
      return pragma.call(this, sql, ...args);
    };
  }
  await import('../dist/index.js');
}

function launch(path, mode, n, slot) {
  const env = { ...process.env, DB_FILE_PATH: path, RAG_MEMORY_EMBEDDINGS: 'off' };
  delete env.RAG_MEMORY_NO_AUTOSTART;
  delete env.MEMORY_DB_PATH;
  const child = spawn(process.execPath, [file, 'engine', mode, String(n), String(slot)], { env });
  const st = { child, out: '', err: '', closed: false };
  child.stdin.on('error', () => {}); // an early exit is reported with its stderr below
  child.stdout.setEncoding('utf8').on('data', s => { st.out += s; });
  child.stderr.setEncoding('utf8').on('data', s => { st.err += s; });
  st.done = new Promise(resolve => child.once('close', (code, signal) => {
    st.closed = true;
    resolve({ code, signal });
  }));
  st.send = data => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
  st.response = async id => {
    const deadline = Date.now() + 25000;
    for (;;) {
      const reply = st.out.split('\n').slice(0, -1).filter(Boolean).map(line => JSON.parse(line)).find(x => x.id === id);
      if (reply) return reply.result;
      if (st.closed || Date.now() >= deadline) throw Error('missing response ' + id);
      await sleep(10);
    }
  };
  return st;
}

async function boot(path, mode, n) {
  if (mode === 'same-list') {
    const db = new Database(path);
    try { assert.equal(db.pragma('journal_mode = WAL', { simple: true }), 'wal'); }
    finally { db.close(); }
  }
  const children = Array.from({ length: n }, (_, i) => launch(path, mode, n, i));
  const timer = setTimeout(() => children.forEach(s => { if (!s.closed) s.child.kill('SIGKILL'); }), 35000);
  try {
    const results = await Promise.allSettled(children.map(async st => {
      st.send({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05',
        capabilities: {}, clientInfo: { name: 'startup-test', version: '1' } } });
      assert.equal((await st.response(1)).serverInfo.name, 'rag-memory-server');
      st.send({ method: 'notifications/initialized' });
      st.send({ id: 2, method: 'tools/list', params: {} });
      const { tools } = await st.response(2);
      assert.equal(tools.length, 38);
      assert.equal(new Set(tools.map(t => t.name)).size, 38);
      if (mode === 'same-list') assert.match(st.err, /R2 shared list/);
      if (mode === 'wal') assert.match(st.err, /R2 WAL SQLITE_BUSY/);
    }));
    for (const st of children) st.child.stdin.end();
    const exits = await Promise.all(children.map(s => s.done));
    const applied = [];
    for (const [i, st] of children.entries()) {
      const ran = [...st.err.matchAll(/R2 applying (\d+)/g)].map(m => Number(m[1]));
      applied.push(...ran);
      console.log(mode, n, st.child.pid, results[i].status, exits[i], 'applied', JSON.stringify(ran));
      if (results[i].status === 'rejected' || exits[i].code !== 0) console.error(results[i].reason, st.err);
    }
    assert(results.every(r => r.status === 'fulfilled'), 'one or more original children failed');
    for (const exit of exits) assert.deepEqual(exit, { code: 0, signal: null });
    assert.deepEqual(applied.sort((a, b) => a - b), mode === 'existing' ? [] : versions);
    const db = new Database(path, { readonly: true });
    try {
      assert.deepEqual(db.prepare('SELECT version FROM schema_migrations ORDER BY version').pluck().all(), versions);
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
      assert.deepEqual(db.pragma('foreign_key_check'), []);
    } finally { db.close(); }
  } finally {
    clearTimeout(timer);
    for (const st of children) if (!st.closed) st.child.kill('SIGKILL');
    await Promise.all(children.map(s => s.done));
  }
}

async function receipt() {
  // A peer applies v13 after the preflight read. Reporting the first element
  // of that old list would attribute v13 to this process instead of v14.
  const { makeManager } = await import('./helpers/engine-test-db.mjs');
  const { manager, cleanup } = await makeManager();
  const pending = MigrationManager.prototype.getPendingMigrations;
  try {
    await manager.rollbackMigration(12);
    MigrationManager.prototype.getPendingMigrations = function () {
      const before = pending.call(this);
      MigrationManager.prototype.getPendingMigrations = pending;
      assert.deepEqual(before.map(m => m.version), [13, 14]);
      const peer = new Database(manager.db.name);
      try {
        const step = migrations.find(m => m.version === 13);
        peer.transaction(() => {
          step.up(peer);
          peer.prepare('INSERT INTO schema_migrations(version, description) VALUES (?, ?)').run(13, step.description);
        }).immediate();
      } finally { peer.close(); }
      return before;
    };
    const result = await manager.runMigrations();
    assert.equal(result.applied, 1);
    assert.deepEqual(result.appliedMigrations.map(m => m.version), [14]);
  } finally { MigrationManager.prototype.getPendingMigrations = pending; cleanup(); }
}

if (process.argv[2] === 'engine') {
  await engine(process.argv[3], Number(process.argv[4]), Number(process.argv[5]));
} else {
  const dir = mkdtempSync(join(tmpdir(), 'ragmem-concurrent-'));
  const cases = {
    fresh2: () => boot(join(dir, 'fresh2'), 'fresh', 2),
    fresh3: () => boot(join(dir, 'fresh3'), 'fresh', 3),
    race2: () => boot(join(dir, 'race2'), 'same-list', 2),
    race3: () => boot(join(dir, 'race3'), 'same-list', 3),
    wal: () => boot(join(dir, 'locked'), 'wal', 1),
    recovery: () => boot(join(dir, 'recovery'), 'recovery', 1),
    receipt,
    existing: async () => {
      const path = join(dir, 'old');
      await boot(path, 'seed', 1);
      const before = hash(path);
      await boot(path, 'existing', 3);
      assert.equal(hash(path), before);
    },
  };
  try {
    for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(cases)) {
      try { await cases[name](); console.log('PASS', name); }
      catch (e) { console.error('FAIL', name, e); process.exitCode = 1; }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
