import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getAllMCPTools } from '../dist/src/tools/tool-registry.js';

// Frozen tools/list result at cc3c407. Never derive the baseline from the running registry.
const before = JSON.parse(readFileSync(new URL('./fixtures/tools-list-6.5.0.json', import.meta.url))).tools;
const tools = getAllMCPTools();
const byName = new Map(tools.map(t => [t.name, t]));

test('C1 names, order and annotations', () => {
  const identity = ({ name, annotations }) => ({ name, annotations });
  assert.equal(tools.length, 38);
  assert.deepEqual(tools.map(identity), before.map(identity));
});

test('C2 serialized input schemas except descriptions', () => {
  const shape = schema => JSON.stringify(schema, (key, value) => key === 'description' && typeof value === 'string' ? undefined : value);
  for (const t of before) {
    assert.equal(shape(byName.get(t.name).inputSchema), shape(t.inputSchema), t.name);
  }
});

test('C3 UTF-8 budgets', () => {
  const bytes = Buffer.byteLength(JSON.stringify(tools));
  const oversized = tools.filter(t => Buffer.byteLength(t.description) >= 900);
  assert.ok(bytes < 32600 && !oversized.length,
    bytes + ' bytes, descriptions >= 900 bytes: ' + oversized.map(t => t.name).join(', '));
});

// Follow nested schemas too. An argument name alone must never satisfy a prose check.
function* descriptions(schema, field = '') {
  if (Object.hasOwn(schema, 'description')) yield [field, schema.description];
  for (const [name, child] of Object.entries(schema.properties ?? {})) yield* descriptions(child, name);
  if (schema.items) yield* descriptions(schema.items, field + ' item');
  for (const [i, child] of (schema.anyOf ?? []).entries()) yield* descriptions(child, field + ' option ' + i);
}

const checked = new Set();
function facts(name, ...patterns) {
  checked.add(name);
  test('C4 ' + name, () => {
    const t = byName.get(name);
    const prose = [t.description, ...Array.from(descriptions(t.inputSchema), ([, s]) => s)].join('\n');
    const missing = patterns.filter(p => !p.test(prose));
    assert.deepEqual(missing.map(String), [], name + ' missing ' + missing.join(', '));
  });
}

facts('createEntities', /searchNodes first/i, /existing name.*add.*observations/i, /type.*except.*CONCEPT/i,
  /duplicate active text.*links new sources.*null in (?:that|the matching) observation_ids slot/i);
facts('createRelations', /from (?:->|→) to/i, /creates? missing endpoints.*CONCEPT/i,
  /endpoint_embedding_status.*n\/a.*already existed/i);
facts('addObservations', /existing entit/i, /append only/i, /correctObservation/,
  /same active text.*only links new sources/i, /null.*observation_ids/, /prefix.*\[YYYY-MM-DD\].*unless a valid date prefix is present/i,
  /RAG_MEMORY_CALENDAR_TZ/, /duplicate matching ignores the prefix.*note/i);
facts('updateRelations', /existing relation by exact from, to and relationType/i, /only supplied fields change/i,
  /replaces the entire metadata object/i);
facts('embedAllEntities', /vectors.*names, types and selected active observations/i, /embedded and total counts/i);
for (const name of ['correctObservation', 'retractObservation', 'purgeObservation']) {
  test('C4 ' + name + ' line identification', () => {
    const { old_text, whole_line } = byName.get(name).inputSchema.properties;
    assert.match(old_text.description, /copying.*lookup.*wrong line.*pass.*change/i);
    assert.match(old_text.description, /unless whole_line is true.*letter.*unique/i);
    assert.match(old_text.description, /unless whole_line is true.*NFC\/NFD/i);
    assert.match(old_text.description, /case, spaces and line breaks matter/i);
    assert.match(old_text.description, /shared text (?:only )?without whole_line.*fails? without changes/i);
    assert.doesNotMatch(old_text.description, /shared text fails|whole_line is true,? NFC\/NFD match/i);
    assert.match(old_text.description, name === 'purgeObservation' ? /all revisions/i : /active lines/i);
    assert.match(whole_line.description, /default false.*true.*(?:wordless|no words)/i);
    assert.match(whole_line.description, /old_text.*entire line, exactly as stored.*date.*spacing.*line breaks.*Unicode form/i);
    assert.match(whole_line.description, /observation_id.*identical lines/i);
  });
}
facts('correctObservation', /only an active revision/i, /check replaced.*intended/i);
facts('retractObservation', /only an active revision/i, /returns observation_id, status and content/i,
  /check content.*intended/i, /restoreObservation.*undo/i);
facts('restoreObservation', /restore only a retracted revision to active/i);
facts('approveObservation', /accept only a provisional revision as active/i);
facts('declineObservation', /only a provisional revision as retracted/i, /required reason/i);
facts('purgeObservation', /irreversib/i, /every later revision.*same root/i, /prefer retractObservation/i,
  /do not.*personal data.*old_text/i, /without text or IDs/i);
facts('getObservationHistory', /only.*lookup.*past revisions/i, /exactly one.*entity_name.*observation_id.*root_id/i,
  /narrow.*status.*contains.*limit/i, /limit.*roots.*revisions.*recent/i);
facts('deleteObservations', /deprecated/i, /retracts active.*exact text/i, /including dates/i,
  /multiple active lines.*whole call fails with no changes/i, /prefer retractObservation/i);
facts('hybridSearch', /graph.*opt-in/i, /off by default/i, /re-?ranks/i, /adds no candidates/i,
  /relevance_score.*rank score/i, /only within one call/i, /result cap and retrieval depth/i,
  /previews are not evidence/i, /getDetailedContext.*full text/i);
test('C4 hybridSearch scope and useGraph', () => {
  const { scope, useGraph } = byName.get('hybridSearch').inputSchema.properties;
  assert.match(scope.description, /matching document chunks only.*excludes graph chunks/i);
  assert.match(scope.description, /reads type and created.*frontmatter/i);
  assert.match(useGraph.description, /legacy.*can degrade ranking.*compatibility or evaluation only/i);
  assert.match(useGraph.description, /false for normal search/i);
});
facts('searchNodes', /semantic.*entit/i, /relations among/i);
facts('openNodes', /exact entity names/i);
facts('getNeighbors', /connected entities/i, /both directions/i, /every active observation/i,
  /no size limit.*even at depth 1/i, /relationType or fewer seeds/i);
facts('getDetailedContext', /chunkId.*full text/i, /relationship.*evidence_status/i,
  /refs_available means.*match.*does not establish truth/i);
const cleanup = /vectors, entity links and citing evidence chunks/i;
facts('storeDocument', /overwrite.*same id/i, /no chunking or embedding/i, cleanup);
facts('chunkDocument', /already stored/i, /replace.*existing chunks/i, /overlap.*deprecated/i, cleanup);
for (const [name, key] of [['chunkDocument', 'overlap'], ['syncDocumentFromFile', 'chunkParams']]) {
  test('C4 ' + name + ' rejects nonzero overlap', () => {
    const tool = byName.get(name);
    const text = tool.inputSchema.properties[key].description;
    assert.match(text, /omit (?:overlap )?or pass (?:exactly )?\b0\b\.\s*Other values fail/i);
    assert.doesNotMatch(text, key === 'overlap' ? /[1-9]/ : /overlap[^.\n]*[1-9]/i);
    assert.doesNotMatch(tool.description, /overlap[^.\n]*[1-9]/i);
  });
}
facts('embedChunks', /after chunkDocument/i);
facts('extractTerms', /candidate terms in a stored document/i, /creates no entities/i, /invalid patterns are skipped/i);
facts('linkEntitiesToDocument', /existing entities only to chunks containing their names/i, /missing entities are skipped/i);
facts('listDocuments', /all stored IDs and creation times/i, /omits bodies/i, /include document metadata/i);
facts('readGraph', /all entity names, types, active observations and directed typed relations/i);
facts('syncDocumentFromFile', /custom metadata.*not passed.*lost/i, /client timeout.*server may still finish/i,
  /same call.*unchanged/i, /server reads/i, /outside.*model context/i, /one call/i,
  /delete.*store.*chunk.*embed.*link/i, /recreates the document/i, /content_hash is unchanged and chunks exist.*skips replacement/i,
  /even if metadata, entityNames or chunkParams change/i, /repairs or queues missing vectors in place/i, /disabled/i);
test('C4 syncDocumentFromFile metadata and explicit links', () => {
  const { metadata, entityNames } = byName.get('syncDocumentFromFile').inputSchema.properties;
  assert.match(metadata.description, /source.*path.*updated.*today.*caller.*override/i);
  assert.match(metadata.description, /server always overwrites content_hash/i);
  assert.match(entityNames.description, /existing entities.*only.*chunks.*name appears/i);
  assert.match(entityNames.description, /nonempty.*suppresses.*zero-link warning/i);
});
facts('deleteDocuments', /permanent/i, /chunks.*vectors.*links/i);
facts('deleteEntities', /permanent/i, /relations/i, /observation history/i, /individual deletions can fail silently/i);
facts('deleteRelations', /permanent/i, /keeps? .*entities/i, /chunks/i);
facts('importGraph', /false clears the graph, history and documents/i, /overwrite.*same-ID documents.*chunks.*vectors/i,
  /without observation_roots.*entities\[\]\.observations.*append.*active.*duplicates/i,
  /reindex.*database.*chunkDocument then embedChunks/i,
  /syncDocumentFromFile.*disk.*overwrite.*restored text/i, /embedAllEntities/);
facts('exportGraph', /excludes.*vectors/i, /can exceed.*client/i);
facts('getGraphMetrics', /undirected relationship graph/i, /omit.*empty list.*top entities per metric/i,
  /degree, betweenness, closeness or pagerank.*omit for all four/i);
facts('detectCommunities', /undirected relationships.*Louvain/i, /higher values favor smaller groups/i);
facts('analyzeGraphStructure', /undirected relationships/i, /density, component sizes, isolated nodes/i);
facts('getMigrationStatus', /read-only/i, /opening.*automatically apply migrations.*before this check/i);
facts('runMigrations', /changes the database/i);
facts('rollbackMigration', /data loss/i, /one transaction per step/i, /partial rollback/i,
  /v14 drops chunking_signature without restoring old chunk boundaries/i, /v13 drops observation history/i);
test('C4 reject contradictory claims even alongside correct warnings', () => {
  assert.doesNotMatch(byName.get('rollbackMigration').description, /v14[^.]*restores? (?:old )?chunk boundaries/i);
  assert.doesNotMatch(byName.get('getDetailedContext').description, /refs_available[^.]*(?:proves|establishes) truth/i);
});
facts('getKnowledgeGraphStats', /server\.version/, /model_state/, /coverage.*missing/);

test('C4 every tool has calling guidance checks', () => {
  assert.deepEqual(checked, new Set(byName.keys()));
});

function generated(field, text) {
  return [field + ' parameter', field + ' object', field + ' record', 'Array of ' + field].includes(text)
    || text.endsWith('(fallback)');
}

// In 6.5.0 all 117 named properties had explicit guidance, including 52 whose
// optional/default wrappers lost it on the wire. Five anonymous items or
// alternatives also had real descriptions. Walk the frozen tree to catch omissions.
test('C5 retain every documented argument path', () => {
  function check(old, current, path, field, named = false) {
    if (named || (old.description && !generated(field, old.description))) {
      assert.ok(current.description?.trim(), path);
    }
    for (const [name, child] of Object.entries(old.properties ?? {})) {
      check(child, current.properties[name], path + '.' + name, name, true);
    }
    if (old.items) check(old.items, current.items, path + '[]', field + ' item');
    for (const [i, option] of (old.anyOf ?? []).entries()) {
      check(option, current.anyOf[i], path + '.anyOf[' + i + ']', field + ' option ' + i);
    }
  }
  for (const t of before) check(t.inputSchema, byName.get(t.name).inputSchema, t.name, '');
});

test('C5 omit generated argument labels', () => {
  for (const t of tools) {
    for (const [field, text] of descriptions(t.inputSchema)) {
      assert.ok(text?.trim() && !generated(field, text), t.name + ': ' + text);
    }
  }
});

test('C5 retain guidance on optional and defaulted arguments', () => {
  for (const name of ['createEntities', 'addObservations']) {
    const batch = Object.values(byName.get(name).inputSchema.properties)[0];
    assert.match(batch.items.properties.status.description, /provisional.*approveObservation/i);
    assert.match(batch.items.properties.sources.description, /omit unknown/i);
  }
  const { excludePattern, content, chunkParams } = byName.get('syncDocumentFromFile').inputSchema.properties;
  assert.match(excludePattern.description, /before hashing.*dotAll.*invalid patterns fail/i);
  assert.match(content.description, /override.*skip reading/i);
  assert.match(chunkParams.description, /maxTokens.*overlap.*\b0\b/);
  assert.match(byName.get('correctObservation').inputSchema.properties.change_kind.description, /world_change.*stopped being true/);
});

test('C6 plain English without markup or usage lists', () => {
  for (const t of tools) {
    for (const [, text] of [['', t.description], ...descriptions(t.inputSchema)]) {
      assert.match(text, /[a-z]/i);
      assert.doesNotMatch(text, /<\/?[a-z][^>]*>|\(!important!\)|\*|when to use|^\s*[-•]\s|[^\x20-\x7e\n→]/im, t.name);
    }
  }
});
