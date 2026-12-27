// Count actual slot-key reads, independent of CPU speed. A per-vector scan
// of all possible owners makes both first stats and background work quadratic.
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { registerVecSlotFunctions } from '../dist/src/vecSlots.js';
import { createHash } from 'node:crypto';
import { makeManager, installFakeEmbedder } from './helpers/engine-test-db.mjs';

const { manager: m, dbPath, cleanup } = await makeManager();
try {
  const db = m.db;
  m.embeddingsMode = 'lazy';
  installFakeEmbedder(m);
  await m.startReconciliation();
  const n = 48;
  for (let i = 0; i < n; i++) {
    await m.syncDocumentFromFile('/row.md', 'doc' + i, { content: 'original ' + i });
  }
  const coverage = async () => (await m.getKnowledgeGraphStats()).server.coverage.chunk;
  const row = id => db.prepare('SELECT rowid, input_hash FROM chunk_metadata WHERE document_id=?').get(id);
  db.exec('DELETE FROM chunks WHERE rowid=' + row('doc0').rowid);
  m.coordinator.invalidateCoverage();
  assert.equal((await coverage()).missing, 1);
  await m.coordinator.scanAndBackfill();
  assert.equal((await coverage()).missing, 0);

  // All slots look healthy, but a text change must still trigger re-embedding.
  const changed = 'changed body only';
  db.prepare("UPDATE chunk_metadata SET text=? WHERE document_id='doc1'").run(changed);
  assert.equal((await coverage()).missing, 0);
  await m.coordinator.scanAndBackfill();
  assert.equal(row('doc1').input_hash, createHash('sha256').update(changed).digest('hex'));

  // sqlite-vec reserves its shadow names. Observe the same rows on a
  // second connection without the extension, using the engine's predicate.
  const probe = new Database(dbPath);
  registerVecSlotFunctions(probe);
  let reads = 0;
  probe.function('observe_key', x => { reads++; return x; });
  probe.exec(`CREATE TEMP VIEW chunks_rowids AS
    SELECT rowid, observe_key(chunk_id) AS chunk_id, chunk_offset FROM main.chunks_rowids`);
  let statsReads, backfillReads, orphanReads, legacyReads, repairReads;
  m.db = probe;
  try {
    m.coordinator.invalidateCoverage();
    assert.equal(m.coordinator.coverage().chunk.embedded, n);
    statsReads = reads;
    reads = 0;
    await m.coordinator.scanAndBackfill();
    backfillReads = reads;

    // Add one orphan per normal row, and mark all normal rows as legacy.
    // Normal coverage alone misses correlated lookups in these paths.
    const insert = db.prepare('INSERT INTO chunks(rowid, embedding) VALUES (?, ?)');
    const vec = Buffer.from(new Float32Array(1024).fill(0.01).buffer);
    db.transaction(() => {
      for (let i = 0; i < n; i++) insert.run(BigInt(9000000 + i), vec);
      db.exec('UPDATE chunk_metadata SET provenance_state = NULL');
    })();
    reads = 0;
    m.coordinator.invalidateCoverage();
    assert.equal(m.coordinator.coverage().chunk.orphan_vectors, n);
    orphanReads = reads;
    reads = 0;
    assert.equal(m.coordinator.countNullWithVector(probe), n);
    legacyReads = reads;
    reads = 0;
    assert.equal(m.coordinator.countRepairables(probe), 2 * n);
    repairReads = reads;
  } finally { m.db = db; probe.close(); }
  console.log({ n, statsReads, backfillReads, orphanReads, legacyReads, repairReads });
  for (const [count, rows] of [[statsReads, n], [backfillReads, n], [orphanReads, 2*n], [legacyReads, 2*n], [repairReads, 2*n]]) {
    assert.ok(count >= n && count < rows * 10, 'expected bounded passes over slot owners, got ' + count);
  }
  console.log('SLOT-SCAN OK');
} finally { cleanup(); }
