// T7 R2. A host can replace a failed process and still show a working tool list.
// Count the original children and actual migration bodies, including rolled-back attempts.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import * as sqliteVec from 'sqlite-vec';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { backupBeforeMigration } from '../dist/src/backup/preflight.js';
import { MigrationManager } from '../dist/src/migrations/migration-manager.js';
import { migrations } from '../dist/src/migrations/migrations.js';

const versions = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14];
const file = fileURLToPath(import.meta.url);
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');

const backups = path => readdirSync(dirname(path)).filter(f => f.startsWith(basename(path) + '.v') && f.includes('.bak')).sort();
const walBytes = path => statSync(path + '-wal', { throwIfNoEntry: false })?.size ?? 0;
function waitForFile(file) {
  const end = Date.now() + 15000;
  while (!existsSync(file)) {
    assert(Date.now() < end, 'peer did not reach ' + basename(file));
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
}

function seed(path, version, populated) {
  const db = new Database(path);
  try {
    sqliteVec.load(db);
    db.pragma('journal_mode = WAL');
    db.exec(`CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY, description TEXT NOT NULL, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    for (const step of migrations.filter(m => m.version <= version)) applyStep(db, step);
    if (populated) db.prepare('INSERT INTO entities(id,name,observations) VALUES (?,?,?)')
      .run('entity_alice', 'Alice', '["preserve"]');
  } finally { db.close(); }
}

function applyStep(db, step) {
  db.transaction(() => {
    step.up(db);
    db.prepare('INSERT INTO schema_migrations(version,description) VALUES (?,?)').run(step.version, step.description);
  }).immediate();
}

async function engine(mode, count, slot) {
  const path = process.env.DB_FILE_PATH;
  if (mode === 'same-list') {
    // Synchronize the initial read before any process can reserve the writer.
    const run = MigrationManager.prototype.runMigrations;
    MigrationManager.prototype.runMigrations = function (...args) {
      const pending = this.getPendingMigrations.bind(this);
      this.getPendingMigrations = () => {
        const list = pending();
        assert.deepEqual(list.map(m => m.version), versions);
        writeFileSync(path + '.ready-' + slot, 'ready');
        for (let i = 0; i < count; i++) waitForFile(path + '.ready-' + i);
        console.error('R2 shared list');
        return list;
      };
      return run.apply(this, args);
    };
  }
  if (mode === 'late' && slot !== 0) {
    // Peers arrive while the leader is executing step two.
    waitForFile(path + '.step2');
    writeFileSync(path + '.arrived-' + slot, '');
  }
  if (mode === 'upgrade') {
    // All readers have decided to back up v12. Delay followers until the
    // first migration batch commits, so their copies would actually be v14.
    const backup = Database.prototype.backup;
    Database.prototype.backup = function (...args) {
      writeFileSync(path + '.copy-' + slot, '');
      for (let i = 0; i < count; i++) waitForFile(path + '.copy-' + i);
      if (slot !== 0) waitForFile(path + '.committed');
      return backup.apply(this, args);
    };
    const run = MigrationManager.prototype.runMigrations;
    MigrationManager.prototype.runMigrations = async function (...args) {
      const result = await run.apply(this, args);
      if (slot === 0) writeFileSync(path + '.committed', '');
      return result;
    };
  }
  for (const step of migrations) {
    const up = step.up;
    step.up = db => {
      console.error('R2 applying ' + step.version);
      if (mode === 'late' && slot === 0 && step.version === 2) {
        writeFileSync(path + '.step2', '');
        for (let i = 1; i < count; i++) waitForFile(path + '.arrived-' + i);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800);
      }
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
          if (mode === 'recovery') {
            console.error('R2 injected SQLITE_BUSY_RECOVERY');
            throw new Database.SqliteError('database is locked', 'SQLITE_BUSY_RECOVERY');
          }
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
  // An empty version table keeps the first write inside step one. This
  // also exposes a deferred transaction that reads before reserving a writer.
  if (mode === 'same-list') seed(path, 0, false);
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
      st.send({ id: 3, method: 'tools/call', params: { name: 'getKnowledgeGraphStats', arguments: {} } });
      const response = await st.response(3);
      assert.ok(response && !response.isError, JSON.stringify(response));
      if (mode === 'same-list') assert.match(st.err, /R2 shared list/);
      if (mode === 'wal') assert.match(st.err, /R2 WAL SQLITE_BUSY/);
      if (mode === 'recovery') assert.match(st.err, /R2 injected SQLITE_BUSY_RECOVERY/);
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
    assert(!readdirSync(dirname(path)).some(f => f.startsWith(basename(path) + '.bak.partial-')),
      'private backup left behind');
    const copies = backups(path);
    const inside = mode !== 'upgrade' ? [] : copies.map(name => {
      const bak = new Database(join(dirname(path), name), { readonly: true });
      try {
        return { name, version: bak.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get(),
          rows: bak.prepare('SELECT name, observations FROM entities').all() };
      } finally { bak.close(); }
    });
    console.log(mode, 'copies', JSON.stringify(mode === 'upgrade' ? inside : copies), 'walBytes', walBytes(path));
    assert(results.every(r => r.status === 'fulfilled'), 'one or more original children failed');
    for (const exit of exits) assert.deepEqual(exit, { code: 0, signal: null });
    const initial = { existing: 14, upgrade: 12, resume: 6 }[mode] ?? 0;
    assert.deepEqual(applied.sort((a, b) => a - b), versions.filter(v => v > initial));
    if (mode === 'upgrade') {
      assert.equal(readdirSync(dirname(path)).filter(f => f.startsWith(basename(path) + '.copy-')).length, n);
      assert.deepEqual(inside, [{ name: basename(path) + '.v12.bak', version: 12,
        rows: [{ name: 'Alice', observations: '["preserve"]' }] }]);
    } else assert.deepEqual(copies, [], 'unexpected recovery files');
    assert.equal(walBytes(path), 0, 'WAL not empty after shutdown');
    const db = new Database(path, { readonly: true });
    try {
      assert.deepEqual(db.prepare('SELECT version FROM schema_migrations ORDER BY version').pluck().all(), versions);
      if (mode === 'upgrade') {
        assert.deepEqual(db.prepare('SELECT content FROM entity_observations').pluck().all(), ['preserve']);
      }
      assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
      assert.deepEqual(db.pragma('foreign_key_check'), []);
    } finally { db.close(); }
  } finally {
    clearTimeout(timer);
    for (const st of children) if (!st.closed) st.child.kill('SIGKILL');
    await Promise.all(children.map(s => s.done));
  }
}

// Even the version ledger must wait for a recovery point on a populated
// unversioned database. Full slots are not permission to create a table.
async function fullSlots(dir) {
  const path = join(dir, 'unversioned');
  const seed = new Database(path);
  try { seed.exec('CREATE TABLE original(value); INSERT INTO original VALUES(42)'); }
  finally { seed.close(); }
  for (const suffix of ['', '.1', '.2']) writeFileSync(path + '.v0.bak' + suffix, 'existing');
  process.env.DB_FILE_PATH = path;
  process.env.RAG_MEMORY_NO_AUTOSTART = '1';
  const { RAGKnowledgeGraphManager } = await import('../dist/index.js?full');
  const manager = new RAGKnowledgeGraphManager();
  try {
    await assert.rejects(manager.initialize({ skipModel: true }), /all 3 recovery-point slots/);
    assert.deepEqual(manager.db.prepare('SELECT name FROM sqlite_schema').pluck().all(), ['original']);
    assert.equal(manager.db.prepare('SELECT value FROM original').pluck().get(), 42);
    const status = await manager.getMigrationStatus();
    assert.equal(status.currentVersion, 0);
    assert.equal(status.pendingCount, versions.length);
    assert.deepEqual(manager.db.prepare('SELECT name FROM sqlite_schema').pluck().all(), ['original']);
    assert.equal(backups(path).length, 3);
    for (const name of backups(path)) assert.equal(readFileSync(join(dir, name), 'utf8'), 'existing');
  } finally { manager.cleanup(); }
}

// The retry must copy the changed source, discard every obsolete snapshot,
// and refuse to migrate a source that keeps changing.
async function changedDuringCopy(dir, mode) {
  const path = join(dir, mode);
  seed(path, 12, true);
  process.env.DB_FILE_PATH = path;
  process.env.RAG_MEMORY_NO_AUTOSTART = '1';
  const { RAGKnowledgeGraphManager } = await import('../dist/index.js?copy=' + mode);
  const manager = new RAGKnowledgeGraphManager();
  const backup = Database.prototype.backup;
  const temps = [];
  Database.prototype.backup = async function (dest, ...args) {
    assert(temps.every(p => !existsSync(p)), 'previous private copy still present at retry');
    temps.push(dest);
    const result = await backup.call(this, dest, ...args);
    const peer = new Database(path);
    try {
      if (mode === 'continuous' || temps.length === 1) {
        peer.prepare('UPDATE entities SET observations = ?').run(JSON.stringify(['revision-' + temps.length]));
      } else if (mode === 'peer') {
        for (const step of migrations.filter(m => m.version > 12)) applyStep(peer, step);
      }
    } finally { peer.close(); }
    return result;
  };
  try {
    const run = manager.initialize({ skipModel: true });
    if (mode === 'continuous') {
      await assert.rejects(run, /changed during backup/);
      assert.equal(temps.length, 3);
      assert.equal(manager.db.prepare('SELECT max(version) FROM schema_migrations').pluck().get(), 12);
      assert.deepEqual(backups(path), []);
    } else {
      await run;
      assert.equal(temps.length, 2);
      assert.equal(manager.db.prepare('SELECT max(version) FROM schema_migrations').pluck().get(), 14);
      assert.deepEqual(manager.db.prepare('SELECT content FROM entity_observations').pluck().all(), ['revision-1']);
      if (mode === 'peer') assert.deepEqual(backups(path), []);
      else {
        assert.deepEqual(backups(path), [mode + '.v12.bak']);
        const saved = new Database(path + '.v12.bak', { readonly: true });
        try {
          assert.equal(saved.prepare('SELECT max(version) FROM schema_migrations').pluck().get(), 12);
          assert.equal(saved.prepare('SELECT observations FROM entities').pluck().get(), '["revision-1"]');
        } finally { saved.close(); }
      }
    }
    assert(temps.every(p => !existsSync(p)));
  } finally {
    Database.prototype.backup = backup;
    manager.cleanup();
    console.log(mode, 'copies attempted', temps.length);
  }
}

async function checkVersion(dir, recorded) {
  const path = join(dir, 'mismatch-' + recorded);
  const db = new Database(path);
  try {
    db.exec('CREATE TABLE example(value); INSERT INTO example VALUES(1)');
    if (recorded) db.exec('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY); INSERT INTO schema_migrations VALUES(11)');
    await assert.rejects(backupBeforeMigration(db, path, [13], 12), /different schema version/);
    assert.deepEqual(backups(path), []);
    assert(!readdirSync(dir).some(f => f.startsWith(basename(path) + '.bak.partial-')));
    const version = recorded ? 11 : 0;
    const result = await backupBeforeMigration(db, path, [13], version);
    assert.equal(result.path, path + '.v' + version + '.bak');
  } finally { db.close(); }
}

// Simulate a locked private file without depending on POSIX/Windows delete semantics.
async function cleanupFailure(dir, mode) {
  const path = join(dir, 'cleanup-' + mode);
  seed(path, 12, true);
  const db = new Database(path);
  const backup = db.backup.bind(db);
  const unlink = fs.unlinkSync;
  let failedDeletes = 0;
  fs.unlinkSync = file => {
    if (String(file).startsWith(path + '.bak.partial-')) {
      failedDeletes++;
      throw Object.assign(new Error('injected busy unlink'), { code: 'EBUSY' });
    }
    return unlink(file);
  };
  syncBuiltinESMExports();
  try {
    db.backup = async (...args) => {
      const result = await backup(...args);
      if (mode === 'error') throw new Error('original copy error');
      if (mode === 'stale') db.prepare('UPDATE entities SET observations = ?').run('["changed"]');
      if (mode === 'peer') {
        const peer = new Database(path);
        try {
          for (const step of migrations.filter(m => m.version > 12)) applyStep(peer, step);
        } finally { peer.close(); }
      }
      return result;
    };
    const manager = new MigrationManager(db);
    for (const step of migrations) manager.addMigration(step);
    if (mode === 'error') await assert.rejects(manager.runMigrations(), /^Error: original copy error$/);
    else if (mode === 'stale') await assert.rejects(manager.runMigrations(), /changed during backup/);
    else {
      const result = await manager.runMigrations();
      assert.equal(result.applied, mode === 'peer' ? 0 : 2);
      assert.equal(result.currentVersion, 14);
    }
    assert.equal(failedDeletes, 1);
    assert.equal(manager.getCurrentVersion(), mode === 'error' || mode === 'stale' ? 12 : 14);
    assert.equal(backups(path).length, mode === 'writer' ? 1 : 0);
  } finally {
    fs.unlinkSync = unlink;
    syncBuiltinESMExports();
    db.close();
  }
}

// Exercise the final wait deterministically. Leave 20ms in the budget, then
// advance the monotonic clock as a timer wakes after the deadline. The fake
// succeeds on a third call so a missing deadline fails instead of hanging CI.
async function walPolicy(mode) {
  process.env.RAG_MEMORY_NO_AUTOSTART = '1';
  const { RAGKnowledgeGraphManager } = await import('../dist/index.js?wal-policy');
  const manager = new RAGKnowledgeGraphManager();
  const calls = [];
  let now = 0;
  const clock = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { configurable: true, value: () => now });
  const probe = { pragma(sql) {
    if (!/^journal_mode\s*=\s*WAL$/i.test(sql)) return;
    calls.push(now);
    if (calls.length === 1) {
      now = 4980;
      setTimeout(() => { now = 5001; }, 0);
      throw new Database.SqliteError('initial lock', mode === 'other' ? 'SQLITE_READONLY' : 'SQLITE_BUSY');
    }
    if (calls.length === 2 && mode === 'expiry') throw new Database.SqliteError('last lock', 'SQLITE_BUSY');
    return 'wal';
  } };
  try {
    const result = manager.enableWalAtStartup(probe);
    if (mode === 'edge') await result;
    if (mode === 'expiry') await assert.rejects(result, { code: 'SQLITE_BUSY', message: 'last lock' });
    if (mode === 'other') await assert.rejects(result, { code: 'SQLITE_READONLY' });
    assert.deepEqual(calls, mode === 'other' ? [0] : [0, 5001]);
  } finally {
    if (clock) Object.defineProperty(performance, 'now', clock);
    else delete performance.now;
    console.log(mode, 'attempts at', calls);
  }
}

async function receipt(all = false) {
  // A peer applies v13 after the initial read. Reporting the first element
  // of that old list would attribute v13 to this process instead of v14.
  const dir = mkdtempSync(join(tmpdir(), 'ragmem-receipt-'));
  process.env.DB_FILE_PATH = join(dir, 'test.db');
  process.env.RAG_MEMORY_NO_AUTOSTART = '1';
  const { RAGKnowledgeGraphManager } = await import('../dist/index.js?receipt=' + all);
  const manager = new RAGKnowledgeGraphManager();
  await manager.initialize({ skipModel: true });
  const pending = MigrationManager.prototype.getPendingMigrations;
  try {
    await manager.rollbackMigration(12);
    MigrationManager.prototype.getPendingMigrations = function () {
      const before = pending.call(this);
      MigrationManager.prototype.getPendingMigrations = pending;
      assert.deepEqual(before.map(m => m.version), [13, 14]);
      const peer = new Database(manager.db.name);
      try {
        applyStep(peer, migrations.find(m => m.version === 13));
        if (all) applyStep(peer, migrations.find(m => m.version === 14));
      } finally { peer.close(); }
      return before;
    };
    const result = await manager.runMigrations();
    assert.equal(result.applied, all ? 0 : 1);
    assert.deepEqual(result.appliedMigrations.map(m => m.version), all ? [] : [14]);
    console.log('receipt', result, backups(manager.db.name));
    assert.deepEqual(backups(manager.db.name), all ? [] : ['test.db.v13.bak']);
  } finally {
    MigrationManager.prototype.getPendingMigrations = pending;
    manager.cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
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
    edge: () => walPolicy('edge'),
    expiry: () => walPolicy('expiry'),
    other: () => walPolicy('other'),
    full: () => fullSlots(dir),
    changed: () => changedDuringCopy(dir, 'once'),
    continuous: () => changedDuringCopy(dir, 'continuous'),
    peerDuringRetry: () => changedDuringCopy(dir, 'peer'),
    noLedger: () => checkVersion(dir, false),
    wrongLedger: () => checkVersion(dir, true),
    cleanupError: () => cleanupFailure(dir, 'error'),
    cleanupStale: () => cleanupFailure(dir, 'stale'),
    cleanupPeer: () => cleanupFailure(dir, 'peer'),
    cleanupWriter: () => cleanupFailure(dir, 'writer'),
    receipt,
    completed: () => receipt(true),
    late2: () => boot(join(dir, 'late2'), 'late', 2),
    late5: () => boot(join(dir, 'late5'), 'late', 5),
    resume: () => { const path = join(dir, 'v6'); seed(path, 6, false); return boot(path, 'resume', 2); },
    upgrade2: () => { const path = join(dir, 'v12a'); seed(path, 12, true); return boot(path, 'upgrade', 2); },
    upgrade4: () => { const path = join(dir, 'v12b'); seed(path, 12, true); return boot(path, 'upgrade', 4); },
    existing: async () => {
      const path = join(dir, 'old');
      await boot(path, 'seed', 1);
      const before = hash(path);
      await boot(path, 'existing', 3);
      assert.equal(walBytes(path), 0, 'WAL not empty before file hash');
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
