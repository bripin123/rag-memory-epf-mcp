// A lossy entity id must never authorize another name to read, mutate or delete the row.
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { deleteVector, slotState } from '../dist/src/vecSlots.js';
import { makeManager, installFakeEmbedder } from './helpers/engine-test-db.mjs';

const { manager: m, cleanup, dir } = await makeManager();
const original = 'A/B 시험', other = 'A-B 시험', peer = 'Peer';
const entity = (name, content = 'alpha') => ({ name, entityType: 'CONCEPT', observations: [content] });
const link = (from, to) => ({ from, to, relationType: 'USES' });
const db = m.db;
const snapshot = () => JSON.stringify([
  ...['entities', 'observation_roots', 'entity_observations', 'observation_sources', 'observation_events',
      'relationships', 'documents', 'chunk_metadata', 'chunk_entities', 'entity_embedding_metadata']
    .map(table => db.prepare(`SELECT * FROM ${table}`).all()),
  db.prepare('SELECT rowid, hex(embedding) FROM entity_embeddings').all(),
  db.prepare('SELECT rowid, hex(embedding) FROM chunks').all(),
]);
let checks = 0;
async function refuses(label, call, error = /entity_name_collision/) {
  const before = snapshot();
  const changes = db.prepare('SELECT total_changes()').pluck();
  const n = changes.get();
  await assert.rejects(call, error, label);
  assert.equal(changes.get(), n, label + ' touched rows before refusal');
  assert.ok(snapshot() === before, label + ' changed the graph');
  checks++;
}

let second;
try {
  m.embeddingsMode = 'lazy';
  installFakeEmbedder(m);
  const [a, b] = await m.createEntities([entity(original), entity(peer, 'beta')]);
  await m.createRelations([link(original, peer), link(peer, original)]);
  await m.storeDocument('doc', 'Peer and A-B 시험');
  await m.chunkDocument('doc');
  assert.equal(db.prepare('SELECT count(*) FROM entity_embeddings').pluck().get(), 2);
  assert.equal((await m.openNodes([original, peer])).relations.length, 2);
  assert.equal((await m.openNodes([other])).entities.length, 0);

  await refuses('upsert', () => m.createEntities([entity(other, 'wrong')]), err =>
    err.message.includes('entity_name_collision') && err.message.includes(other) &&
    !err.message.includes(original));
  await refuses('later item', () => m.createEntities([entity('Fresh'), entity(other)]));
  await refuses('within request', () => m.createEntities([entity('X/Y'), entity('X-Y')]));
  await refuses('case', () => m.createEntities([entity('a/B 시험')]));
  await refuses('combining marks', () => m.createEntities([entity('e\u0301'), entity('e\u0300')]));
  await refuses('history', () => m.getObservationHistory({ entity_name: other }));
  await refuses('metrics', () => m.getGraphMetrics([peer, other], ['degree']));
  await refuses('neighbors', () => m.getNeighbors([peer, other]));
  await refuses('add', () => m.addObservations([
    { entityName: peer, contents: ['more'] }, { entityName: other, contents: ['wrong'] },
  ]));
  await refuses('retract', () => m.deleteObservations([
    { entityName: peer, observations: b.observations }, { entityName: other, observations: a.observations },
  ]));
  for (const relation of [link(other, peer), link(peer, other)]) {
    await refuses('create edge', () => m.createRelations([link('Fresh', peer), relation]));
    await refuses('delete edge', () => m.deleteRelations([link(peer, original), relation]));
    await refuses('update edge', () => m.updateRelations([link(peer, original), relation].map(r => ({ ...r, confidence: 0.2 }))));
  }
  await refuses('two fresh endpoints', () => m.createRelations([link('X/Y', 'X-Y')]));
  await refuses('link', () => m.linkEntitiesToDocument('doc', [peer, other]));
  await refuses('sync', () => m.syncDocumentFromFile('/doc', 'doc', { content: 'Changed', entityNames: [peer, other] }));
  const dump = (...entities) => ({ entities: [entity('Fresh'), ...entities] });
  for (const merge of [true, false]) {
    await refuses('import', () => m.importGraph(dump({ ...entity(other), id: 'entity_a_b_시험' }), { merge }));
    await refuses('id-less', () => m.importGraph(dump(entity(other)), { merge }));
    await refuses('id occupied', () => m.importGraph(dump({ ...entity('Unrelated'), id: 'entity_a_b_시험' }), { merge }));
    await refuses('name occupied', () => m.importGraph(dump({ ...entity(original), id: 'external' }), { merge }));
    await refuses('batch import', () => m.importGraph(dump(entity('X/Y'), entity('X-Y')), { merge }));
  }
  await refuses('delete', () => m.deleteEntities([peer, other]));
  await m.deleteEntities(['Unknown']);
  assert.equal((await m.openNodes([original])).entities.length, 1);
  assert.equal((await m.getObservationHistory({ entity_name: original })).roots.length, 1);
  assert.equal((await m.getObservationHistory({ entity_name: 'Unknown' })).roots.length, 0);
  assert.equal((await m.getNeighbors([original])).entities.length, 2);
  assert.ok(original in (await m.getGraphMetrics([original], ['degree'])).metrics.degree);
  const [retry, fresh] = await m.createEntities([entity(original), entity('Fresh')]);
  assert.equal(retry.created, false);
  assert.deepEqual(retry.observation_ids, [null]);
  assert.equal(fresh.created, true);
  assert.equal((await m.linkEntitiesToDocument('doc', [peer])).linkedEntities, 1);
  await m.createEntities([entity('é'), entity('e\u0301')]);
  assert.equal((await m.openNodes(['é', 'e\u0301'])).entities.length, 2);

  await m.importGraph({ entities: [{ ...entity('Outside'), id: 'abc' }, entity('Legacy')] });
  assert.equal(db.prepare("SELECT id FROM entities WHERE name='Outside'").pluck().get(), 'abc');
  assert.equal((await m.getObservationHistory({ entity_name: 'Legacy' })).roots.length, 1);
  await refuses('external id alias', () => m.createEntities([entity('outside')]));
  assert.equal((await m.getObservationHistory({ entity_name: 'Outside' })).roots.length, 1);
  await m.addObservations([{ entityName: 'Outside', contents: ['extra'] }]);
  await m.createRelations([link('Outside', peer)]);
  assert.equal((await m.getNeighbors(['Outside'])).entities.length, 2);
  assert.ok('Outside' in (await m.getGraphMetrics(['Outside'], ['degree'])).metrics.degree);
  assert.equal((await m.updateRelations([{ ...link('Outside', peer), confidence: 0.5 }])).updated, 1);
  await m.deleteRelations([link('Outside', peer)]);
  assert.equal((await m.getNeighbors(['Outside'])).entities.length, 1);
  assert.equal((await m.getObservationHistory({ entity_name: 'Outside' })).roots.length, 2);
  const pair = await m.createEntities([entity('Repeat'), entity('Repeat')]);
  assert.deepEqual(pair.map(r => r.created), [true, false]);
  assert.equal((await m.getObservationHistory({ entity_name: 'Repeat' })).roots.length, 1);
  await refuses('empty name', () => m.createEntities([entity('')]), /invalid_entity_name/);
  await refuses('null id', () => m.importGraph({ entities: [{ ...entity('Broken'), id: null }] }), /invalid_entity_id/);
  await refuses('invalid unicode', () => m.createEntities([entity('High\ud800')]), /invalid_entity_name/);
  await refuses('numeric id', () => m.importGraph({ entities: [{ ...entity('Num'), id: 7.5 }] }), /invalid_entity_id/);
  db.exec(`CREATE TRIGGER fault BEFORE DELETE ON entities WHEN OLD.name='Fresh'
           BEGIN SELECT RAISE(ABORT,'injected delete error'); END`);
  await m.deleteEntities(['Fresh', 'Legacy']);
  db.exec('DROP TRIGGER fault');
  assert.deepEqual((await m.openNodes(['Fresh', 'Legacy'])).entities.map(e => e.name), ['Fresh']);

  // SQLite's UTF-8 binding replaces an unpaired surrogate with U+FFFD.
  // It must not turn malformed input into a successful exact lookup or delete.
  const literal = { from: 'Paper\uFFFD', to: peer, relationType: 'USES\uFFFD' };
  await m.createRelations([literal]);
  assert.equal((await m.openNodes([literal.from])).entities.length, 1);
  assert.equal((await m.openNodes(['Paper!'])).entities.length, 0);
  await refuses('malformed exact name', () => m.openNodes(['Paper\uD800']), /invalid_entity_name/);
  await refuses('malformed edge type', () => m.deleteRelations([
    link(original, peer), { ...literal, relationType: 'USES\uD800' },
  ]), /invalid_relation_type/);
  await refuses('malformed edge filter', () => m.getNeighbors([peer], 1, 'USES\uDC00'), /invalid_relation_type/);
  await m.deleteEntities([literal.from]);

  // Concatenation and case folding can alias two different endpoint/type triples,
  // even though the entity ids themselves are distinct.
  const first = link('AB', 'XY_ENTITY_Z');
  const alias = { from: 'AB', to: 'Z', relationType: 'USES_ENTITY_XY' };
  const lower = { ...first, relationType: 'uses' };
  const edgeError = /relation_id_collision/;
  await refuses('batch edge', () => m.createRelations([first, alias]), edgeError);
  const [created] = await m.createRelations([first]);
  assert.equal(created.to, first.to);
  assert.deepEqual(await m.createRelations([first]), []);
  for (const mismatch of [lower, alias]) {
    await refuses('edge upsert', () => m.createRelations([link('Unwritten', peer), mismatch]), edgeError);
    await refuses('edge update', () => m.updateRelations([
      { ...link(peer, original), confidence: 0.7 }, { ...mismatch, confidence: 0.1 },
    ]), edgeError);
    // Deletion already matches the entire triple, so the other triple remains untouched.
    const before = snapshot();
    await m.deleteRelations([mismatch]);
    assert.ok(before === snapshot());
  }
  const incoming = { id: 'rel_entity_ab_uses_entity_xy_entity_z', source_entity: 'entity_ab',
                     target_entity: 'entity_z', relationType: 'USES_ENTITY_XY' };
  for (const merge of [true, false]) {
    await refuses('import edge', () => m.importGraph({
      entities: [entity('Z')], relations: [incoming],
    }, { merge }), edgeError);
  }
  const external = { ...incoming, id: 'external', target_entity: 'entity_peer', relationType: 'LINK' };
  await refuses('import edge id reused', () => m.importGraph({
    relations: [external, { ...external, relationType: 'BACKS' }],
  }), edgeError);
  assert.equal((await m.importGraph({ relations: [external] })).imported.relations, 1);
  assert.equal((await m.updateRelations([{ ...first, confidence: 0.25 }])).updated, 1);
  assert.equal(db.prepare('SELECT confidence FROM relationships WHERE id=?').pluck().get(incoming.id), 0.25);

  // A second connection writes while the first awaits inference. The entire batch must
  // already be visible, and a stale callback must leave the replacement vector alone.
  second = new m.constructor();
  await second.initialize({ skipModel: true });
  second.embeddingsMode = 'lazy';
  installFakeEmbedder(second);
  const embed = m.gate.embedFn;
  // A failed best-effort cleanup must never turn a committed write into a failed call.
  db.pragma('busy_timeout = 1');
  try {
    m.gate.embedFn = async () => {
      second.db.exec('BEGIN IMMEDIATE');
      throw new Error('injected locked inference');
    };
    const [locked] = await m.createEntities([entity('Locked')]);
    assert.equal(locked.embedding_status, 'queued');
    assert.equal((await second.openNodes(['Locked'])).entities.length, 1);
  } finally {
    if (second.db.inTransaction) second.db.exec('ROLLBACK');
    db.pragma('busy_timeout = 5000');
    m.gate.embedFn = embed;
  }

  let seen, replacement;
  m.gate.embedFn = async text => {
    m.gate.embedFn = embed;
    seen = await second.openNodes(['R/S', 'Later']);
    await second.deleteEntities(['R/S']);
    await second.createEntities([entity('R-S', 'replacement')]);
    return embed(text);
  };
  const [stale] = await m.createRelations([link('R/S', 'Later')]);
  assert.equal(seen.relations.length, 1);
  assert.equal(stale.endpoint_embedding_status.from, 'queued');
  assert.equal((await m.openNodes(['R-S', 'Later'])).relations.length, 0);
  assert.ok(db.prepare("SELECT 1 FROM entity_embedding_metadata WHERE entity_id='entity_r_s'").get());
  assert.equal((await m.getObservationHistory({ entity_name: 'R-S' })).roots.length, 1);

  // Unlike CRUD follow-up embedding, document inference is BEFORE the commit.
  // Recheck names inside the write transaction after the initial preflight passed.
  m.gate.embedFn = async text => {
    m.gate.embedFn = embed;
    await second.deleteEntities(['R-S']);
    await second.createEntities([entity('R/S', 'new')]);
    replacement = snapshot();
    return embed(text);
  };
  await assert.rejects(m.syncDocumentFromFile('/doc', 'doc', {
    content: 'Changed Peer R-S', entityNames: [peer, 'R-S'],
  }), /entity_name_collision/);
  assert.ok(snapshot() === replacement, 'sync committed a document after a concurrent collision');
  // An observation-id writer has no name argument. Its failed inference must also
  // leave a concurrently created replacement and its verified vector untouched.
  const [owner] = await m.createEntities([entity('I/D')]);
  m.gate.embedFn = async () => {
    m.gate.embedFn = embed;
    await second.deleteEntities(['I/D']);
    await second.createEntities([entity('I-D', 'different owner')]);
    replacement = snapshot();
    throw new Error('injected inference failure');
  };
  await m.correctObservation({ observation_id: owner.observation_ids[0], old_text: owner.observations[0], content: 'corrected' });
  assert.ok(snapshot() === replacement, 'failed inference deleted a replacement vector');

  // Interleave precisely after the observation commit, before embedding even starts.
  const [beforeSwap] = await m.createEntities([entity('B/C')]);
  const tryEmbed = m.tryEmbedEntity;
  m.tryEmbedEntity = async (...args) => {
    m.tryEmbedEntity = tryEmbed;
    await second.deleteEntities(['B/C']);
    await second.createEntities([entity('B-C')]);
    replacement = snapshot();
    m.gate.embedFn = async () => { throw new Error('must not embed the replacement'); };
    m.embeddingCache.clear();
    return tryEmbed.call(m, ...args);
  };
  await m.retractObservation({ observation_id: beforeSwap.observation_ids[0], old_text: beforeSwap.observations[0] });
  m.gate.embedFn = embed;
  assert.ok(snapshot() === replacement, 'owner was captured after the transaction');

  // Probe the read-to-write gap from another connection, without relying on timing.
  const [race] = await m.createEntities([entity('Race', 'approved')]);
  const probe = [];
  second.db.pragma('busy_timeout = 0');
  try {
    for (const method of ['observationOwner', 'entityInputHash']) {
      const originalMethod = m[method];
      m[method] = (...args) => {
        const value = originalMethod.apply(m, args);
        try {
          second.db.exec('BEGIN IMMEDIATE');
          second.db.exec('ROLLBACK');
          probe.push([method, 'unlocked']);
        } catch (err) {
          if (err.code !== 'SQLITE_BUSY') throw err;
          probe.push([method, 'reserved']);
        }
        return value;
      };
    }
    await m.retractObservation({ observation_id: race.observation_ids[0], old_text: race.observations[0] });
  } finally {
    delete m.observationOwner;
    delete m.entityInputHash;
    second.db.pragma('busy_timeout = 5000');
  }
  assert.deepEqual(probe, [['observationOwner', 'reserved'], ['entityInputHash', 'reserved']]);

  // An older inference finishing last must not erase a newer vector for the SAME owner.
  for (const fail of [false, true]) {
    const name = fail ? 'Late failure' : 'Late result';
    const [item] = await m.createEntities([entity(name, 'approved')]);
    let fresh, during;
    m.gate.embedFn = async text => {
      m.gate.embedFn = embed;
      during = m.coordinator.coverage().entity.verified;
      await second.retractObservation({ observation_id: item.observation_ids[0], old_text: item.observations[0] });
      fresh = snapshot();
      if (fail) throw new Error('late model failure');
      return embed(text);
    };
    const [late] = await m.addObservations([{ entityName: name, contents: ['later'] }]);
    assert.equal(late.embedding_status, 'queued');
    assert.ok(fresh && snapshot() === fresh, 'late cleanup changed the latest vector');
    assert.equal(m.coordinator.coverage().entity.verified, during + 1, 'stale coverage');
    const [row] = (await second.openNodes([name])).entities;
    assert.equal(row.observations.length, 1);
    assert.ok(row.observations[0].endsWith('later'));
    const vector = db.prepare(`SELECT m.rowid, m.input_hash, m.entity_id FROM entity_embedding_metadata m
      JOIN entities e ON e.id=m.entity_id WHERE e.name=?`).get(name);
    assert.equal(vector.input_hash, m.entityInputHash(vector.entity_id));
    assert.equal(slotState(db, 'entity_embeddings', vector.rowid), 'valid');
  }

  // Metadata alone cannot vouch for a current vector. Force an inference failure
  // without a preceding mutation so the cleanup itself has to reject bad rows.
  for (const damage of ['input_hash', 'profile_id', 'provenance_state', 'absent']) {
    const [item] = await m.createEntities([entity('Bad ' + damage)]);
    const id = db.prepare('SELECT id FROM entities WHERE name=?').pluck().get(item.name);
    const meta = db.prepare('SELECT rowid FROM entity_embedding_metadata WHERE entity_id=?').pluck();
    const rowid = meta.get(id);
    assert.equal(slotState(db, 'entity_embeddings', rowid), 'valid');
    if (damage === 'absent') {
      db.transaction(() => deleteVector(db, 'entity_embeddings', rowid)).immediate();
    } else {
      db.prepare(`UPDATE entity_embedding_metadata SET ${damage}=NULL WHERE entity_id=?`).run(id);
    }
    m.embeddingCache.clear();
    m.gate.embedFn = async () => { throw new Error('injected failed refresh'); };
    try {
      assert.equal(await m.tryEmbedEntity(id), 'queued');
    } finally {
      m.gate.embedFn = embed;
    }
    assert.equal(meta.get(id), undefined, damage);
    assert.equal(slotState(db, 'entity_embeddings', rowid), 'absent');
    assert.equal(await m.tryEmbedEntity(id), 'embedded');
    assert.equal(slotState(db, 'entity_embeddings', meta.get(id)), 'valid');
  }

  // Full replace refuses a conflicting destination. Restore the very same dump into
  // an empty target, retaining external ids, history and relationships.
  const backup = await m.exportGraph();
  await m.importGraph({}, { merge: false });
  assert.equal((await m.openNodes([original])).entities.length, 0);
  await m.importGraph(backup, { merge: false });
  assert.equal((await m.openNodes([original, peer])).relations.length, 2);
  assert.equal((await m.getObservationHistory({ entity_name: 'Outside' })).roots.length, 2);
  await m.deleteEntities(['Outside']);
  assert.equal((await m.openNodes(['Outside'])).entities.length, 0);

  // The public MCP boundary must not trust a bare id from another database.
  // Use a separate, empty database and a real tools/call, with the model disabled.
  const client = new Client({ name: 'identity', version: '1' });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../dist/index.js', import.meta.url))],
      env: { DB_FILE_PATH: join(dir, 'mcp.db'), RAG_MEMORY_EMBEDDINGS: 'off' },
    }));
    const call = (name, args) => client.callTool({ name, arguments: args });
    const read = async () => {
      const out = await call('exportGraph', {});
      assert.ok(!out.isError);
      const { metadata, ...rows } = JSON.parse(out.content[0].text);
      return rows;
    };
    const restored = await call('importGraph', { data: backup, merge: false });
    assert.ok(!restored.isError, restored.content[0].text);
    const before = await read();
    assert.equal(before.entities.length, backup.entities.length);
    assert.equal(before.relations.length, backup.relations.length);
    assert.equal(before.entity_observations.length, backup.entity_observations.length);

    const root = backup.observation_roots.find(r => r.entity_id === 'entity_a_b_시험');
    const revision = backup.entity_observations.find(r => r.root_id === root.root_id);
    const edge = { id: 'unverified', source_entity: root.entity_id, target_entity: 'entity_peer', relationType: 'OTHER' };
    const source = backup.entities.find(e => e.id === root.entity_id);
    const target = backup.entities.find(e => e.id === edge.target_entity);
    const evidence = { observation_id: revision.observation_id, source_kind: 'decision',
                       source_ref: 'foreign-ref', recorded_at: revision.recorded_at };
    const event = { event_id: 'foreign-event', root_id: root.root_id, event: 'add',
                    to_id: revision.observation_id, recorded_at: revision.recorded_at };
    const unrelated = backup.entity_observations.find(r => r.entity_id === target.id);
    const otherRoot = backup.observation_roots.find(r => r.root_id === unrelated.root_id);
    const named = { entities: [source, target], observation_roots: [root, otherRoot],
                    entity_observations: [revision, unrelated] };
    for (const data of [
      { observation_roots: [], observation_sources: [evidence] },
      { observation_roots: [], observation_events: [event] },
      { ...named, entity_observations: [unrelated], observation_sources: [evidence] },
      { ...named, observation_roots: [otherRoot], observation_events: [event] },
      { ...named, observation_events: [{ ...event, from_id: unrelated.observation_id }] },
      { ...named, observation_events: [{ ...event, to_id: unrelated.observation_id }] },
      { ...named, entity_observations: [{ ...revision, entity_id: target.id }] },
      { ...named, entity_observations: [{ ...revision, supersedes_id: unrelated.observation_id }, unrelated] },
      { observation_roots: [{ ...root, root_id: 'foreign-root', projection_order: 900 }] },
      { entity_observations: [revision] },
      { entities: [{ name: original }], observation_roots: [root], entity_observations: [revision] },
      { entities: [target], relations: [edge] },
      { entities: [source], relations: [edge] },
      { entities: [{ id: '', name: 'No id' }] },
      { entities: [{ id: 'no-name', name: '' }] },
    ]) {
      for (const merge of [true, false]) {
        const out = await call('importGraph', { data, merge });
        assert.equal(out.isError, true, out.content[0].text);
        assert.match(out.content[0].text, /entity_identity_unverified/);
        assert.deepEqual(await read(), before, 'an unverified import changed the database');
      }
    }
    const conflict = await call('importGraph', {
      data: { entities: [{ ...source, name: other }], observation_roots: [root], entity_observations: [revision] },
    });
    assert.equal(conflict.isError, true);
    assert.match(conflict.content[0].text, /entity_name_collision/);
    assert.deepEqual(await read(), before);
    const complete = await call('importGraph', {
      data: { ...named, observation_sources: [evidence], observation_events: [event] },
    });
    assert.ok(!complete.isError, complete.content[0].text);
    const after = await read();
    assert.equal(after.observation_sources.length, before.observation_sources.length + 1);
    assert.equal(after.observation_events.length, before.observation_events.length + 1);
    console.log('  OK: MCP full restore, named history and 31 refused imports with unchanged graph');
  } finally { await client.close(); }

  console.log(`entity-name-collision: ${checks} zero-write refusals, controls and concurrent writes OK`);
} finally {
  second?.cleanup();
  cleanup();
}
