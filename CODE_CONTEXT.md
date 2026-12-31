# CODE_CONTEXT.md — rag-memory-epf-mcp

> Curated SSOT for coding conventions in this repo. Read before writing or modifying code.
> Not generated: every claim here was measured against the tree, not inferred. Update it when a
> pattern changes, and say what you measured.
>
> This repo has no markdown frontmatter and no commit trailers. Do not introduce either.
>
> **Before reading any code here, check which checkout you are in.** The main folder
> `~/Development/rag-memory-epf-mcp` is **not** guaranteed to be `main`. As of 2026-08-22 (end of
> session 44) the repo was cleaned up to a single branch `main` and a single worktree at v5.3.1 —
> but that is a snapshot, not an invariant, so run the check below rather than trusting this line.
> Earlier that same day this tree held `probe/ranking-ablation` (forked at v5.2.0, with uncommitted
> PROBE-ONLY edits shifting line numbers by ~14) and was read for a whole session as if it were the
> shipped engine; the `useGraph` default alone differed, which was the exact thing being evaluated.
>
> **The check that catches this regardless of layout** — compare the tree against the engine that is
> actually running, before trusting anything you read:
>
> ```bash
> node -p "require('./package.json').version"   # the tree you are about to read
> git worktree list                             # every checkout and its branch
> # compare with server.version from the MCP getKnowledgeGraphStats() response
> ```
>
> Line numbers cited in this file are on **origin/main**.

---

## 0. Versioning — what counts as a break

The compatibility contract is the **public surface**: tool names and signatures, argument and
return shapes, the MCP schema, and the database schema. A change that leaves all of those intact
is at most a minor, however much it changes the *numbers* inside.

**Derived-link density is explicitly not part of the contract.** `chunk_entities` is a derived
index — the engine decides what to put there and revises that judgement as it gets better. Two
releases that link the same corpus differently are not incompatible with each other; nothing a
caller wrote against the old one stops working. Say "linking got more precise" in the changelog
and ship a minor.

This is written down because it went the other way once: 6.0.0 was released as a major for
tightening alias linking, and the follow-up was staged first as 7.0.0 and then as 6.1.0 for
tightening it further. Neither touched a signature, and both were undoing links that should not
have existed — a fix, not a feature. They shipped as 6.0.1. When in doubt about minor vs patch,
ask whether a caller gains anything they can call; if the answer is "the same calls just return
better data", it is a patch.

Bump major when a caller has to change something: a tool renamed or removed, an argument's meaning
changed, a return field dropped, a migration a caller must run.

6.5.0 makes `old_text` required in three tools, which this rule calls a major; the owner chose the number.

---

## 1. Architecture

Single MCP stdio server. One SQLite file per project is the whole persistence layer — there is no
external service, no daemon, no second store.

```
index.ts                        5,477 lines. The engine class + the MCP server, one file.
  class RAGKnowledgeGraphManager   all engine behaviour (writers, readers, search, documents)
  server.setRequestHandler(ListToolsRequestSchema)   tool listing  (5220)
  server.setRequestHandler(CallToolRequestSchema)    one switch, one case per tool  (5227)

src/observations/               v13 observation lifecycle
  schema.ts       OBSERVATION_SCHEMA_SQL — the DDL string shared by migration and tests
  lifecycle.ts    addRevision · correctRevision · transitionStatus · linkSources · recordEvent
  projection.ts   rebuildProjection (active rows -> entities.observations) · deleteStaleKgChunks
  history.ts      getObservationHistory — the only surface that returns non-active revisions

src/migrations/
  migrations.ts         the migration list. Each entry = { version, description, up, down }
  migration-manager.ts  applies them in order and records schema_migrations

src/tools/              MCP tool *declarations* only (no behaviour)
  knowledge-graph-tools.ts · rag-tools.ts · graph-query-tools.ts
  graph-analytics-tools.ts · migration-tools.ts
  tool-registry.ts      allTools = spread of the five groups; convertToMCPTool; validateToolArgs
  types.ts              ToolDefinition · ToolCapabilityInfo · ToolRegistrationDescription

src/backup/preflight.ts   pre-migration backup (Online Backup API) into the next free recovery slot; verified (quick_check + FTS5 integrity-check), published no-clobber via link(), bounded, fails closed when full
src/embeddingGate.ts      embedding model lifecycle: on-demand load, idle unload, serial inference queue
src/backfillCoordinator.ts  background embedding backfill
src/modelCache.ts         version-independent model cache (v3.6)
src/chunkerC.ts           document chunking — structure-anchored chunker "c1" (there is no src/chunkText.ts) · an oversize block that reaches the fallback is split by a verified token window, with the previous linear scan kept when no candidate verifies (signature fallback=cp-window-N; a cp-exact-N stamp stays current format)
src/kg/relation-evidence.ts  evidence-v1 relationship chunks (kg-relation-evidence): codepoints, fingerprint, comparison value, item resolution, dependency lookups, reader reference status

test/*.test.mjs           plain node scripts. No framework. They import ../dist/index.js.
```

### Tables (13)

`entities` · `relationships` · `documents` · `chunk_metadata` · `chunk_entities` ·
`entity_embedding_metadata` · `embedding_profiles` · `embedding_backfill_failures` ·
`server_meta` · and the v13 lifecycle four: `observation_roots` · `entity_observations` ·
`observation_sources` · `observation_events`.

Vectors live in sqlite-vec `vec0` virtual tables (`entity_embeddings`, chunk embeddings), fixed
at **1024 dimensions** (`index.ts` fails fast on a mismatch). FTS5 provides BM25.

### The retrieval path (measured 2026-08-22 against a live 2,874-chunk / 600-entity corpus)

**Graph edges are built by string matching only. No embedding is involved in link creation.**
`autoLinkEntities` (index.ts:2765, run after every embed/sync) fills `chunk_entities` by three
lexical paths:

1. `buildEntityMatcher(name)` — CJK substring / Latin word-boundary against `chunk.text`.
   **Since 6.1.0 the word-boundary test has a second arm.** `\b` asserts a transition between a
   word char and a non-word char, so when the *name's own edge* is punctuation — and ours
   routinely are, e.g. `Widget Review (2026-05-27)` — there is no transition to assert and
   `\bname\b` can never match, however the text reads. Measured 2026-08-23 on a live
   2,913-chunk corpus: **23 standalone occurrences across 13 names** were invisible. The second
   arm (`standaloneIndex`) accepts an occurrence whose both neighbours are non-word, which is
   what `\b` was reaching for; `Data` still does not match inside `Database`. It runs on the
   **original** text, not a lowercased copy — folding can change length (`İ` → two units) and
   path 3 hands these indices to the codepoint table. Regression:
   `test/entity-name-boundary.test.mjs`.
2. **observation aliases** — every `[\w\-]+\.\w{1,4}` token of length >= 4 found anywhere in that
   entity's observations, matched as a lowercase substring of `chunk.text`. **Gated since 5.4.0**:
   the token must pass `looksLikeFilename` (extension whitelist; stem >= 3 chars), be held by at
   most `MAX_ALIAS_OWNERS` = 3 entities, **and appear in the entity's own name** (token or stem).
   See the measurement below for why, and "the magnet" for why owners alone was not enough.
3. `buildEntityRangeFinder` — occurrences of the primary name in the *whole document*, linked to any
   chunk whose `[start_pos, end_pos)` overlaps (recovers names split across a chunk boundary).
   Carries the same second arm as path 1, deduped against the regex hits — the two must agree or
   a name links at chunk level but not at range level.

`linkEntitiesToDocument` (the MCP tool) uses path 1 only.

Measured share of 65,935 links **before the 5.4.0 gate**: name present in the chunk 1,434 (2.2%) ·
alias-only 60,427 (91.6%) · neither 3,563 (5.4%). A re-run on 66,841 links that also credits path 3
puts it at **1,453 legitimate (2.2%) vs 65,388 alias-only (97.8%)**. Path 2 dominated because entity
names in this corpus are sentence-length records (median 41 chars) that never appear verbatim in
prose, so the only thing left to match on was a filename someone happened to mention.

Why the gate is an *owner cap* and not an extension filter: `agents.md` is a real filename, held by
88 entities and occurring in 446 chunks. Two denominators, kept apart: of the **80,096 distinct
(chunk, entity) pairs any alias can reach**, that one token accounts for **39,248 (49.0%)**, and
35,099 (43.8%) have no other alias reason. (An earlier note said 58.7% — that used a token x chunk
product, 92,342, which double-counts pairs reachable by several tokens. Do not reuse that figure.)
Filtering by extension alone still leaves 92.3% of alias links; adding `owners <= 3` drops it to
4.0%. Non-filenames the regex used to accept (`v3.3`, `gpt-5.6`, `1.7mb`, `github.com`, `os.path`)
are now rejected by `looksLikeFilename`, and alias matching now requires token boundaries so
`foo.py` no longer matches inside `notfoo.pyc`.

**The magnet — why the owner cap alone was not enough (7.0.0).** Owners answers "does this token
point at one entity?" and says nothing about "does this entity point at one token?". An entity that
mentions a common filename *once* in its observations therefore attaches to every chunk containing
that filename — and being the only owner, the cap waves it through. The cap stopped the explosion,
not the magnet. Measured after the 6.0.0 cleanup: 2,014 alias-only links remained and 34 entities
held **68.1%** of them; the largest had the entity name in **zero** of its chunks. Requiring the
token (or its stem) to appear in the entity's name drops that to 6 entities / 42.1%, and the ones
that remain are entities that genuinely are about that file.

A chunk-frequency cap was the obvious alternative and was measured, not assumed: a full-corpus
scan is **585ms** on 731 tokens x 2,913 chunks, so cost was never the real objection (an earlier
note in this repo said it was — that was an estimate, not a measurement). It was rejected because
its sweep has no knee (`cf<=60` 3,873 pairs, `<=30` 3,006, `<=10` 1,815) and every cut also removed
legitimate links: `log_coverage.py` occurs in 64 chunks and belongs to an entity that is about
exactly that file. The name condition is structural — no threshold to tune, same meaning as the
corpus grows.

**The cap value is a judgement, not a discovered boundary.** The sweep is smooth — share of those
80,096 surviving: `owners<=1` 1.6% · `<=2` 3.7% · `<=3` 5.2% · `<=4` 7.0% · `<=5` 8.3% · `<=10`
19.9%. There is no knee to point at. 3 keeps the intended case (a file named by one or two records,
plus slack) and cuts the stopword tail; raising it is cheap and reversible.

**Links are a function of when a document was last processed, not of the corpus.** `autoLinkEntities`
only sees the entities that exist at ingest time, and nothing re-links older documents when entities
are added — neither `createEntities` nor `addObservations` calls it, and the writer is
`INSERT OR IGNORE`. So an owner count that crosses the cap later does not retract links already
made. This predates the gate rather than being introduced by it, but it does mean a chunk-frequency
cap cannot be dismissed *for that reason* — the honest reason to skip it is cost (a full-corpus scan
per ingest for a further 1.4pp). Reconciling links on entity change is unbuilt; `chunk_entities` has
no provenance column, so name/range/alias rows cannot be told apart after the fact.

The cap is a cap, not a ban — a filename held by 1-3 entities still links, which is the behaviour
path 2 was written for (`log_coverage.py` -> "기억 커버리지 검출", `slide_kit.py` -> "Deck Authoring
Engine"). Regression: `test/alias-link-gate.test.mjs`.

`provenanceOf` in the evaluation harness labels path-1 links `name` and everything else
`nonliteral`. That label means *"the name is not in the text"*, **not** *"linked by a non-lexical
method"* — there is no such method.

**Search does not use the graph to generate candidates.** `hybridSearch` (index.ts:4243) builds the
pool from vector search over `chunks` plus FTS5, ranks the default call by RRF (k=60; before
search-fusion-rrf only the FTS term was RRF-shaped and was added to a cosine), and with `useGraph: true`
applies `graphBoost` as a re-ranker over that pool (legacy formula). `useGraph` is opt-in, default **false** since v5.3.0; four places must
agree (method signature, dispatch `=== true`, tool JSON, zod default). Relationship traversal is
`openNodes` -> `getNeighbors`, never `useGraph`.
`limit` is both the maximum result count and the retrieval depth: for each query variant the vector query asks for
up to `limit * 3` neighbours (index.ts:4327) and FTS5 for up to `LIMIT limit * 3` rows (index.ts:4371); the per-variant
lists are merged and the final list is cut to `limit`. So `hybridSearch(q, 30)` cut to 10 can differ from
`hybridSearch(q, 10)`, even at the top-1 (`test/search-limit-depth.test.mjs`: target (vector 4, FTS 1) vs competitor
(vector 3, FTS 2) — limit 1 puts the competitor first, limit 2 the target, 1/64+1/61 ≈ 0.03201844 > 1/63+1/62 ≈
0.03200205). That fixture detects the vector depth only (only two documents contain its identifier, so an FTS-only
depth change is not detected there). For comparisons fix the call `limit` and cut `k` from the returned list. This
is documented behaviour, not a defect; no algorithm change.

Optional `scope` resolves document IDs from the stored documents at query time.
Pass the matching chunk rowids to vec0's IN filter and filter FTS before LIMIT.
Recheck IDs and requested frontmatter fields before the final cut. A post-filter alone
loses the 106th-ranked result in `test/search-scope.test.mjs`.

`graphBoost` scores each entity linked to the candidate chunk: query-vector-matched or exact term
match 0.3, substring 0.2, **any whitespace token of the entity name >= 3 chars occurring in the
query 0.15**, plus 0.15 when connected to a vector-matched entity; geometric decay `0.5^i`, hard cap
0.4. Given the alias-heavy link table above, a chunk can be boosted purely for mentioning a common
filename.

**Final score (search-fusion-rrf).** Default call (`useGraph` false, summaries off):
`1/(60 + vectorRank) + 1/(60 + ftsRank)` — `vectorRank` is the position in the merged vector list
(best distance across cross-lingual variants), `ftsRank` the first-seen FTS5 rank (`ftsBoost` already
holds that term); a list the chunk is absent from adds 0. Before this, the default was
`max(vectorSimilarity, relevanceScore) + graphBoost + ftsBoost`, so an FTS-only chunk scored at most
0.0164 against ~0.4-0.6 for every vector candidate and never reached the top (measured: identifier
targets FTS ranked first for 17/20 queries surfaced 7/20). The legacy formula still runs when
`RAG_MEMORY_SEARCH_SUMMARIES=on` or `useGraph: true`. `relevanceScore` comes from
`generateContentSummary` (opt-in), whose `enhanceSimilarityWithContext` adds unbounded query-independent
bonuses (+0.1 per entity mention, +0.05 for digits, +0.03 for "important"-class words), so it can
displace `vectorSimilarity` inside that `max` — measured vector-0 chunks at 1.2-1.7 taking rank 1.

**Query input.** `embeddingInput(text, isQuery, defaultModel)` returns the raw text, except a query under a custom
`EMBEDDING_MODEL`, which keeps `LEGACY_QUERY_INSTRUCTION`; bge-m3 needs no query instruction. The loader returns
`makeEmbedFn(model, IS_DEFAULT_MODEL_CONFIG)` (stub-model test: `test/query-input.test.mjs`).
Up to 6.3.2 queries (not passages) got the bge-v1.5 `Represent this sentence for searching relevant passages: `
prefix, a carry-over from the pre-bge-m3 models; removing it moved 36 of 93 frozen hub queries up and 6 down
(full-corpus vector rank). `isQuery` still keys the embedding cache.

**graphology analytics read `relationships` only.** `_buildGraphologyGraph` (index.ts:4104) loads
entity nodes and `relationships` edges; `chunk_entities` is not in that graph. `getGraphMetrics`
(pagerank/degree/betweenness/closeness), `detectCommunities` (Louvain) and `analyzeGraphStructure`
therefore describe the ~900-edge authored graph, not the ~66k-link bipartite one.

**FTS5 keeps Korean particles attached.** `unicode61 remove_diacritics` (migration 8) splits on
whitespace, so `그래프가` and `그래프` are different tokens (measured: 6 vs 53 chunk hits; English
control `graph` 227). For document FTS, normalize Hangul terms to NFC and strip edge
punctuation before trying a known ending (including stacked particles). Require at least
two remaining codepoints for a stem. Expand only multi-character forms ending in a
Hangul syllable: a lone 이 or a stripped API must stay literal. Keep entity FTS literal: extending the same rule to names lost a top-3
self-hit in a 1,126-name Korean fixture. See `test/korean-fts.test.mjs`.

### Adding a tool — all four edits are required

1. `src/tools/<group>-tools.ts` — capability + description + zod schema + `export const xTool`
2. the group's export map at the bottom of that file
3. `index.ts` `CallToolRequestSchema` switch — a `case "x":` that calls the manager method
4. `README.md` tool count and the group list

Skipping (3) makes the tool listable but uncallable. Skipping (2) makes it invisible. Both fail
silently, which is why `test/tool-contracts.test.mjs` cross-checks the registry against the
dispatch switch in both directions. It does **not** check nested argument schemas — a tool whose
schema omits a field the manager expects still passes, and `validateToolArgs` strips that field on
the way in. That gap cost a full-dump restore its entire revision history once.

---

## 2. Patterns

**Entity id derivation.** Always
`` `entity_${name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '_')}` ``. The `u` flag and `\p{L}`
matter: Korean entity names are normal here. Use `entityIdForName` in `src/observations/history.ts`.

**Entity identity.** The id is lossy. The exact stored spelling is required for name-based
calls, consistent with `openNodes`, the delete tool's exact-name contract and the binary UNIQUE
name index. No implicit case folding or Unicode normalization for equality. Case variants
sharing an id conflict, as do distinct combining marks mapped to the same underscore. NFC/NFD
forms deriving different ids remain separate names. Document text matching is independent.
`openNodes` still looks up names directly. Derived-id calls reject a conflicting name or
id with `entity_name_collision`, without returning the other row. An exact retry is allowed.

Import preserves explicit string ids (including external ids, see the import tool example and
`test/kg-relation-evidence.test.mjs`). An omitted id uses the same derivation throughout.
A named operation uses an external id only for an exact UNIQUE name with a free derived key.
Creation and import also check the derived keys reserved by existing names, scanning names
once per batch. Empty string ids or names in raw legacy dumps survive restore for the evidence
reader. They cannot serve as named write targets. Null ids and malformed strings are invalid.
Check both directions of the pair before merge or replacement. Even `merge:false` refuses a
conflict with the destination. Leave the original untouched. Restore that backup in a
separate empty database. The dump stores documents without their search indexes. Run
`syncDocumentFromFile` for each restored document using its verified body and id, then
verify retrieval, names, histories and edges before switching databases. A synthetic
one-document search returned one hit on the original, zero after import and one after
that sync. There is no automatic repair of old merges.

**MCP imports require source identity.** Include the original entity rows with explicit
nonempty string ids and names for observation roots, revisions and both relationship
endpoints. Sources must include their revisions, roots and owners. Each event needs
its root and any referenced revisions. Both event endpoints and superseded revisions
must belong to the same root. Otherwise the public tool rejects the request with
`entity_identity_unverified` before any database write. The manager's direct id-only
import is reserved for trusted local ids (`test/observation-contracts.test.mjs`,
lifecycle-only import). It warns on stderr for unverified references. Passing those rows directly across databases can still attach
history or relationships to a different owner because the source spelling is unknowable.

Validate a whole batch within its synchronous transaction. Delete uses per-item savepoints
so unrelated item failures still allow the rest to proceed. Capture the observation owner
inside the mutation. Re-embed after commit and never invalidate a replacement entity on
a stale inference. A busy follow-up cleanup returns `queued` for backfill.
See `test/entity-name-collision.test.mjs`.

**Relationship identity.** A lowercased relation id can conceal differences in either
endpoint or the type. Create, update and import check the exact triple for each id before
writing (`relation_id_collision`). Import expects string relationship ids and preserves
external ids. Delete already matches the triple directly and ignores absent triples.
A caller that used a different case to update a relation now gets a conflict.

**Compatibility audit (base 88e51f8).** The graph query tool declares exact spelling for
open and delete. The knowledge graph update tool identifies a relation by all three fields.
A TypeScript AST scan of 77 existing test files and the two KG evaluation scripts
(`kg-defaults/generate-snapshot.mjs`, `kg-relation-evidence/real-model-e2e.mjs`) found
268 direct calls to the 14 affected or control methods in 45 files, counting document
sync with and without explicit names. No within-file literal pair differed only by
case or NFC in object fields `name`, `entityName`, `entity_name`, `from`, `to` or
`relationType`. This does not cover computed names, array-only arguments or live traffic.

**An observation mutation owes four things in one transaction**: mutate, rebuild the projection,
invalidate the entity vector, drop stale KG chunks. `mutateEntityAndInvalidate(entityId, mutate)`
packages all four and skips the last three when `mutate()` returns `false` (meaning *nothing
changed*). `invalidateDerivedForEntity(entityId)` is the last two on their own, for callers already
inside a transaction.

> This is not optional bookkeeping. Doing fewer than four leaves search answering with facts that
> were already corrected, and nothing fails: invalidating without re-embedding drops the vector
> silently, and skipping invalidation keeps the old vector and old KG chunk searchable.
>
> `importGraph` is the one writer that does not call `mutateEntityAndInvalidate` — it batches its
> own transaction and calls `rebuildProjection` + `invalidateDerivedForEntity` per entity. It got
> there by first shipping *without* the invalidation, which produced exactly the stale-search
> defect above. If you add another writer outside the helper, you owe all four explicitly.

**Re-embedding happens after the transaction, never inside it**, and only when the helper reported
a change: `if (changed) await this.tryEmbedEntity(entityId, 'bulk')`.

**Correct, retract and purge name their line twice.** They take the observation id and `old_text`, and
`assertMeantLine` (`src/observations/lifecycle.ts`) compares them inside the write transaction, before the first
write. An id alone replaced the neighbouring line once (2026-08-01) and nothing failed. Its errors never print the text
of the line the id points to: a caller that copies it back passes the check with the wrong line. A line with no words
of its own needs an explicit `whole_line`; accepting it silently let the short one of two overlapping lines be
replaced. Correct and retract compare active lines. Purge compares every revision of the entity, because it can erase
past ones and has no undo, and its reply leaves the erased text and ids out. See `test/observation-old-text.test.mjs`.

**Dedup adds evidence, not revisions.** If the date-stripped content already exists as an `active`
revision, do not insert; link the incoming sources to the existing `observation_id` and push `null`
into the returned `observation_ids`. Build the lookup as `Map<bareContent, observation_id>` — do
not try to strip the `[YYYY-MM-DD]` prefix in SQL.

**Integrity is enforced by SQLite, not by code.** Triggers, partial UNIQUE indexes and
`CHECK (typeof(x) = ...)` carry the invariants. When you add a rule, add it to the DDL in
`schema.ts`, not to a TypeScript guard — a guard only covers the paths that call it.

**Trigger message order is a contract.** BEFORE-INSERT triggers fire top to bottom, and tests
assert on the message text. Reordering `SELECT RAISE(...)` statements changes which error a given
bad row produces.

**Concurrent first boot (T7 R2, macOS 2026-12-24).** During startup,
`enableWalAtStartup` disables SQLite's blocking busy wait for the WAL switch and
yields on `SQLITE_BUSY` or `SQLITE_BUSY_RECOVERY`. The 5 s budget governs scheduling
a wait. Every scheduled wait gets one attempt, even if the timer wakes just past
the deadline. Return that attempt's error if still busy. Other errors propagate
immediately. `configureConnection` restores the normal 5 s busy timeout. Recovery opens use the same WAL setup and retain the keeper backoff.

**One pre-migration recovery point per applied batch.** A preliminary list and a
private Online Backup copy can both go stale. `withMigrationBackup` prepares the copy
outside the transaction. Under BEGIN IMMEDIATE, `MigrationManager.runMigrations`
rechecks the versions and only the process with outstanding work publishes a backup.
An empty file must still be empty under the reservation. Check logical tables,
including virtual tables, since empty FTS and vec0 tables have internal metadata.
For populated files, reject a changed snapshot while work remains. Only this
pre-publication failure can trigger a fresh copy, at most twice after the initial
attempt. Recheck the outstanding versions under the writer reservation each time.
If the source keeps changing or an obsolete copy cannot be removed, refuse the
upgrade. Cleanup failures warn and preserve the original outcome, including a
peer's completed migration. Treat a missing version table as version zero when
checking both the private and published copies. Publish
before creating even the version table. Apply the batch and record its steps in
the same transaction. A failed batch rolls back and leaves its published recovery
point. Peers with no remaining steps discard their private copies.

`test/concurrent-startup.test.mjs` checks original child replies and exits, actual
migration calls, backup versions and WAL size. On macOS, five staggered starts on a
fresh DB ran 13 migrations once with zero backups. Four concurrent v12 upgrades
preserved one v12 recovery point and the observation in v14. Three simultaneous
opens of a migrated DB preserved its SHA-256 with an empty WAL. Keep the regression
for an exhausted backup directory on an unversioned populated DB: even reading
migration status must leave its schema untouched.

**Host disconnect (T7 R3, macOS 2026-12-24).** EOF closes the input half of
stdio. After connection, including when stdin has already ended, yield one event
loop turn for SDK dispatch. Wait for active tools and queued stdout before closing
the transport. The SDK cancels pending replies on close. There is no engine time
limit for this drain: a slow migration or embedding can still need the DB. A stuck
tool or blocked consumer can therefore require a signal. Signals and fatal errors
bypass the drain and use the same one-shot shutdown. Background model loading
alone never delays entry into shutdown.

`test/stdin-eof.test.mjs` sends rollback plus migration or a delayed embedding
and immediately ends input. Check replies, schema and searchable vector contents.
Pass an external mcp-proxy.cjs path to repeat both cases through the default proxy.
In the macOS checks, real BGE-M3 inference also retained a verified vector and
both replies on both paths.

The WAL checkpoint and write notification run before the first await. Gate shutdown
aborts the lock wait. Keep the settle timer referenced while work is pending and
clear it in `finally` (`src/shutdown.ts`). Otherwise even a completed reconciliation
can keep a disconnected engine alive for another five seconds.

`test/bounded-exit.test.mjs` holds a real download lock. On macOS both SIGTERM and
stdin EOF reached shutdown once and exited naturally with code 0. The unresponsive
loader fixture still requires bounded exit after cleanup. Windows uses stdin EOF
for graceful exit. `test/wal-sidecar-guard.test.mjs` uses throwing assertions on
all platforms because its simulated fatal reopen resets the process exit code.
The Windows graph parity fixture allows only a paired vector and final-score delta
up to `3 * 2 ** -24` and still compares the full serialized result after alignment.

**The keeper attempts to empty the WAL. A busy reader can delay that indefinitely.**
`checkpointWal()` runs `wal_checkpoint(TRUNCATE)` when the `-wal` file has bytes in it; it is called
from a 1 s unref'd tick (`startWalKeeper`), ~200 ms after every tool call (`noteActivity`),
synchronously at the top of the shutdown handler, and in `cleanup()` before `close()`. Signals
handled: `SIGINT` `SIGTERM` `SIGHUP` `SIGBREAK`.

> Do not replace this with "SQLite checkpoints on close". It does so only for the *last*
> connection, and only if close runs. Measured 2026-09-20: several engines share one file (one per
> CLI); codex-cli 0.155.1 ends its MCP servers with SIGTERM + stdin EOF and SIGKILLs ~185 ms
> later; Windows terminates children outright; SIGHUP had no handler. Before this, a fresh database
> sat at **4 KB main + 663 KB WAL for as long as the engine ran** — the whole database existed only
> in the WAL, in a folder a sync client uploads file by file. A WAL with frames that outlives its
> process is replayed on the next open against whatever main file is there, and SQLite does not
> check that the two belong together. `test/wal-exit.test.mjs` holds the contract per exit path
> (`WAL_EXIT_ONLY=<path>` runs one); the unfixed engine fails `sighup`, `hardkill` and `not-last`.
>
> The tick decides by the size of the `-wal` file, not by which tool ran, so a new writer needs no
> registration. TRUNCATE rather than PASSIVE because PASSIVE leaves the frames in the file, still
> replayable. A 0-byte `-wal` and a `-shm` left by a hard kill are harmless.
> RESTART (± `journal_size_limit`) is not a substitute: after SIGKILL its WAL replayed onto a
> foreign main file 3/3 times (2026-09-25, `specs/changes/wal-sidecar-guard`).

**A sync client must not own the sidecars, and a swapped `-wal` is detected, not suffered.**
Measured 2026-09-25 (macOS + Google Drive for desktop): the client treated `-wal` as a synced item
and put a new file at the path while the engine held the old one open (`lsof -p` showed the
descriptor inside `FileProvider/…/wharf/delete/`); every write then failed with `SQLITE_IOERR` until
restart. `lsof <path>` cannot see this — it matches the inode now at the path.
`guardSidecars()` sets `com.apple.fileprovider.ignore#P = 1` on `-wal` and `-shm` (darwin only,
fail-open) after `initialize()` and after every reopen, and records the `-wal` inode. The attribute
lives on the inode and SQLite deletes both files when the last connection closes, so it cannot be
set once. The keeper tick calls `walTick()` first: `-wal` inode changed or missing → `reopenDb()`
after active users finish. Tool and checkpoint IOERR take the same route. Stop
admitting new work until that handle is drained. Only a single caller on the
same device and inode (size and mtime fallback on Windows or inode zero), on the idempotence list and below the storm threshold,
may replay once. Recovery applies backoff and the fatal count to background attempts.
Explicit calls can retry an unavailable file immediately without advancing the count. See
`test/wal-sidecar-guard.test.mjs` and `test/db-reopen-race.test.mjs`.

**Database lifetime.** Direct `initialize()` still prepares the database.
The stdio server calls `prepareRuntime()` instead. Only validated tool calls
enter `dispatch()`. Count waiters before awaiting a shared open, including for
EOF drain. `checkDbOpen` runs before each actual open, using a separate process
for external file checks. The default idle timer is 500 ms after tool completion. If blocked, retry
after min(configured idle, 500 ms). A normal idle close waits for maintenance, a successful
checkpoint and an empty WAL. Even during shutdown, with unstable inodes
keep a pending write pending until the final checkpoint folds it. Suspend scheduling while closed. Reuse the
coordinator and its coverage only on a matching device, inode, size and mtime
in nanoseconds and an empty WAL before and after opening. Windows and inode-zero
volumes compare only size and mtime. On change, rerun migrations, profile selection and reconciliation
before admitting the first search. Keep the encoding and model gate for the
whole process. `test/db-lazy-open.test.mjs`, `test/db-open-check.test.mjs`,
`test/db-idle-close.test.mjs`. A close is not proof of remote arrival, and an
unreadable old file can still lose changes since its last successful checkpoint.

**The embedding model is in memory only while it is used (`EmbeddingGate`, `specs/changes/model-on-demand`).** `embed()`
on an idle gate loads and waits; `lazy` does not load at boot; `RAG_MEMORY_MODEL_IDLE_MS` unloads it. `coordinator.eligible`
means "reconciliation settled and the gate can serve", not "model loaded" — do not re-add a readiness check to a search
or write path, or it silently falls to FTS/`queued`. `disposing` alone does not return the memory: the weights also sit in
JS-owned buffers, and an idle server allocates nothing that would trigger a collection, so the loader's `dispose` runs
`collectGarbageNow()` (measured: idle 1.4-1.8 GB without it, 0.52-0.58 GB with it). Faking "model down" in a test means
state `failed`, because `idle` now loads. `test/model-on-demand.test.mjs`.

**Tool declarations carry no logic.** `src/tools/*` is descriptions and zod schemas; behaviour is a
manager method. Keep it that way — `validateToolArgs` is the only bridge.

**KG chunks (kg-relation-evidence).** KG chunks are derived rows (`chunk_type` entity/relationship, no document).
Five obligations. They are covered by the named regression tests for the existing writers and readers; a new
writer must preserve them.
1. Deleting a relationship deletes its chunk, vector and FTS row in the same transaction (`deleteRelations`;
   `test/kg-delete-relation.test.mjs`).
2. `confidence` inside relationship chunk metadata is a display copy; `updateRelations` refreshes it in place and
   never re-embeds (`test/kg-confidence-copy.test.mjs`).
3. Evidence-v1 chunks (`generateRelationEvidenceChunks(items, { formatVersion: 'evidence-v1' })`, manager method
   only, not an MCP tool) cite document chunk codepoint ranges and active observation revisions. `items` is the
   whole set S: on success every relationship chunk is replaced by S's chunks, entity chunks and relationship rows
   stay, `items=[]` leaves no relationship chunk. Any writer that changes a cited observation or document collects
   the citing chunks from evidence metadata BEFORE mutating and deletes them in the same transaction —
   `mutateEntityAndInvalidate(entityId, (kg) => …)` hands observation writers `kg.collect(ids)` / `kg.mark(rowids)`;
   document writers call `collectEvidenceRowidsCitingDocument` (`test/kg-evidence-invalidation.test.mjs`). No
   automatic evidence regeneration is scheduled: the chunk stays absent until the caller explicitly generates again
   (the missing-vector backfill only re-embeds rows that still exist; it never recreates metadata).
4. KG vectors are written only through `writeKgVectorIfCurrent` (dedicated path and backfill): chunk id, text hash,
   comparison value (fingerprint, or legacy source identity + body hash) and the profile current when inference
   started must all still hold; `null` is never equal. A profile change before inference starts embeds under the new
   profile; a change during inference drops the result. A failed full regeneration leaves the previous snapshot
   intact; no partial replacement is published (`test/kg-embed-cas.test.mjs`, `test/kg-evidence-cas.test.mjs`).
5. `getDetailedContext` branches on `chunk_type`; `full_context_available` means "body resolvable", not "evidence
   verified" (`evidence_status`) (`test/kg-detail-context.test.mjs`).
6. **Same-rowid vector rewrites go through `writeVector` (`src/vecSlots.ts`), never DELETE + INSERT** (measured
   2026-11-02, sqlite-vec 0.1.7): vec0 only fills free slots of the latest 1,024-slot chunk, so DELETE + INSERT of a row
   in an older chunk leaks a slot (the hub DB reached 93.5% empty slots). `writeVector` = valid → UPDATE (same slot) ·
   absent → INSERT · validity 0 or shared → verified inline rebuild (`rebuildVecTable` in the caller's transaction)
   first, then INSERT (`InvalidSlotError` only if the slot is still not writable after that repair). Entity re-embed
   keeps its metadata rowid. Real deletes stay deletes but go through `deleteVector` (valid → DELETE, after an inline
   repair if its chunk holds a validity-0 or shared row · validity 0 / shared → the inline repair drops it · absent →
   nothing): vec0 refuses to DELETE a validity-0 row for most bit layouts, so a raw
   `DELETE FROM chunks|entity_embeddings WHERE rowid = …` fails on such a row and aborts the caller's transaction.
   Entity metadata whose vector row is gone is normalized to missing, not deleted (keeps the rowid). A validity-0 slot
   looks free to vec0, so a later insert can share it with the old rowid (`slotState` = `shared`, owned by neither).
   `writeVector`/`deleteVector` repair the table inline (verified rebuild in the caller's transaction) before touching
   a validity-0 or shared slot or deleting next to one; new entity rowids are allocated past both the metadata and the
   vec0 rowids.
   "Has a vector" means **searchable**: use `searchableVectorSql(table, rowidExpr)` (LEFT JOIN `_rowids`/`_chunks` +
   the `vec_slot_valid()` function registered in `openConnection`), not `JOIN <table> ON rowid` — that join is true for
   validity-0 rows. An unresolvable slot position raises (`VecSlotError`); it is never counted as missing or embedded.
   In coverage, background backfill, sanitation and reconciliation use `searchableVectorSql(table, rowidExpr, 'scan')`:
   group slot owners once per statement, including orphan owners. Keep both passes independent.
   With 48 rows the instrumented key reads per pass fell from 4,656 to 96 (`test/slot-scan.test.mjs`).
   The idle rebuild (`maybeRebuildVectors`, WAL keeper tick) and its limits are in `specs/changes/vec-slot-reuse`
   (`test/vec-slot-reuse.test.mjs`, `test/vec-rebuild.test.mjs`).
The no-argument `generateKnowledgeGraphChunks()` keeps the previous entity/triplet bodies, IDs, metadata and counts
(the fixes above still apply); calling it replaces existing evidence relationship chunks with triplet chunks
(`test/kg-defaults.test.mjs`).
The fingerprint serialisation (positional JSON array, evidence in input order, ranges included, sorted source tuples,
`null` for an absent hash, UTF-8, SHA-256 hex) is fixed in `src/kg/relation-evidence.ts`;
`test/kg-evidence-core.test.mjs` pins golden values — changing it is a format change.

---

## 3. Conventions

- **ESM only.** `"module": "ESNext"`, `.js` extensions in relative imports (`'./src/x.js'`) even
  though the sources are `.ts`. `require()` throws `ERR_AMBIGUOUS_MODULE_SYNTAX`.
- **`strict: true`.** `this.db` is nullable; the established idiom is a guard
  (`if (!this.db) throw new Error('Database not initialized')`) at the top of a public method and
  `this.db!` inside nested closures.
- Naming: `camelCase` methods, `snake_case` SQL columns and table names, `SCREAMING_SNAKE` for
  exported SQL/DDL constants, `kebab-case.ts` filenames in `src/`, `kebab-case.test.mjs` in `test/`.
- Column names cross the API boundary as-is (`observation_id`, `revision_no`, `projection_order`).
  Do not camelCase them on the way out — export/import round-trips compare rows directly.
- Comments explain **why**, in the imperative, and cite the spec section or the review finding when
  one exists. Existing v13 comments are the reference for tone.
- Commit messages: `type(scope): summary`, then a body of prose paragraphs explaining the reasoning.
  Conventional-commit types, `!` for breaking. **No trailers.**

---

## 4. Constraints

- **`npm test` = `build → verify:invariants → verify:engine`.** Tests import `dist/`, so testing
  without building verifies the previous compile.
- **Never pipe the verification command.** `npm test | tail` and `| tee` both swallow the exit
  code in zsh (`PIPESTATUS` comes back empty). Redirect to a file and check `$?` separately.
- **Every new `test/*.test.mjs` must be appended to `verify:engine` in `package.json`.** Nothing
  discovers test files; an unwired test never runs again.
- **`PRAGMA foreign_keys` cannot be toggled inside a transaction** — it is a silent no-op there
  (measured: `before=1 · during=1 · after=1`). Anything relying on FK CASCADE must assume FK is on
  from boot.
- `INTEGER NOT NULL` is **not** type enforcement in SQLite (`'2x'` inserts fine) — pair it with
  `CHECK (typeof(col) = 'integer')`.
- `TEXT PRIMARY KEY` **permits NULL** in SQLite — write `NOT NULL` explicitly.
- **`INSERT OR IGNORE` into an `AUTOINCREMENT` table advances `sqlite_sequence` even when the row is
  skipped** (measured 2026-11-12: `embedding_profiles` went 1166 → 1167 → 1168 over two boots with one
  row). `total_changes()` stays 0, so the write-seq signal does not see it, but the file bytes change.
  On a path that runs without a caller asking for a write (boot, idle ticks), `SELECT` first and insert
  only when missing. `test/boot-idempotent.test.mjs` holds the boot path to "same sha256".
- Embedding dimension is **1024, fixed**. Changing the model means a migration, not a config edit.
- **Do not use `VACUUM INTO` to make a recovery point.** VACUUM may renumber the ROWIDs of tables
  without an explicit `INTEGER PRIMARY KEY`, and `entities` is one — `entities_fts` indexes it by
  ROWID, so a renumbered snapshot passes `quick_check` and fails FTS queries after a restore. Use
  `await db.backup(...)` (Online Backup API), which is documented to produce a bitwise-identical
  snapshot. The migration path is async; that was the only reason `VACUUM INTO` looked simpler.
- **`quick_check` does not validate an external-content FTS5 index.** Run
  `INSERT INTO <fts>(<fts>) VALUES('integrity-check')` when you need to know a snapshot is usable.
- **Publish a file no-clobber with `linkSync`, not `renameSync`.** rename overwrites silently.
- **The suite has to pass on the release runner, not only on the machine it was written on.** On 2026-11-12
  two things differed there: Node 24.22.2 has a 64 KiB `Buffer` pool (8 KiB on 24.12.0), so `Buffer.from(buf)`
  returned a pooled view where an independent copy was promised (use `Buffer.allocUnsafeSlow` + `copy` when
  `byteOffset` 0 matters); and the runner's `sqlite3` opens a WAL database read-only without its `-shm`, which
  the macOS 15 binary refuses. `.github/workflows/test.yml` runs every test command on each push to `main` and
  lists all that fail, so check it before pushing a version tag.
- **`tsc` does not clean `dist/`.** An output whose source was deleted stays there and is packed (`files`
  includes `dist`): `dist/src/chunkText.js` shipped for months after `src/chunkText.ts` was removed. When a
  source file is deleted, delete its `dist/` outputs too; a build on the runner starts from a clean checkout.
- Node **>= 24** (`engines`). Published to npm as `rag-memory-epf-mcp`; **31 projects consume it**,
  so a schema or tool-contract change is a fleet event, not a local one.
- A migration must be all-or-nothing: one transaction, and gates (`PRAGMA foreign_key_check`, plus
  a byte-exact projection comparison) inside it before it commits.
- **A fail-closed guard that blocks the normal path is not a guard.** The backup preflight learned
  this by breaking re-initialisation on a fresh database.
- **Do not try to prove two SQLite files hold the same logical state.** Three versions of the backup
  gate tried and all three leaked: schema version is not identity, a UUID stored in the database is
  copied with the file, and a full row digest still misses `sqlite_sequence`, hidden rowids, 64-bit
  integer precision and the INTEGER/REAL storage class — while `VACUUM INTO` may itself renumber
  ROWIDs. If a decision seems to need that proof, change the decision: writing a new snapshot
  alongside the old one needs no comparison at all.

---

## 5. Tech Stack Quick Reference

TypeScript 5.6 (ES2022, ESM) · better-sqlite3 12 · sqlite-vec 0.1 · FTS5 ·
`@modelcontextprotocol/sdk` 1.27 · `@huggingface/transformers` (Xenova/bge-m3, 1024d) ·
graphology (+ communities-louvain, metrics, shortest-path) · tiktoken · zod 3 ·
tests = `node:assert/strict` in `.test.mjs`, no runner.

---

## 6. Common Tasks

| Task | Where |
|---|---|
| Add a migration | `src/migrations/migrations.ts` — new `{ version, description, up, down }`; DDL goes in a shared constant if a test needs it |
| Add an MCP tool | the four edits in §1 |
| Change observation behaviour | `src/observations/lifecycle.ts` + the calling writer in `index.ts`, inside `mutateEntityAndInvalidate` (or, if already in a transaction, `rebuildProjection` + `invalidateDerivedForEntity`) |
| Add a test | new `test/*.test.mjs` + wire into `verify:engine` |
| Release | push `main` and wait for the `test` workflow on that commit → release commit (version, README changelog, `docs/UPDATING.md`) → push, wait for `test` again → `git tag -a vX.Y.Z -m vX.Y.Z` on the release commit and push the tag → the `publish` workflow runs `prepublishOnly` and `npm publish` through npm trusted publishing (no login, no 2FA). Publishing from a laptop is the fallback only; its browser approval expires after about five minutes |
| Verify | `npm test > <logfile> 2>&1` as the LAST command, so the harness sees npm's own exit code (an `echo` after it exits 0 even when tests fail) — never pipe, and set `RAG_MEMORY_REALDATA_DB` to a pre-v13 copy to include the real-data regression |

---

## 7. File References

- `src/observations/schema.ts` — the DDL, and the clearest statement of the v13 invariants
- `index.ts` `mutateEntityAndInvalidate` / `invalidateDerivedForEntity` — the four-part transaction contract, and the one exception (`importGraph`) that pays it manually
- `src/tools/knowledge-graph-tools.ts` `addObservationsTool` — the tool-declaration template
- `test/observation-schema.test.mjs` — how to test a trigger, including isolated-schema controls
- `docs/UPDATING.md` — version-update reliability runbook (v3.6)
- Design spec and plan for v13 live in the framework repo, not here:
  `RAGMemory-Claude-memory-management-and-optimised-workflow/docs/superpowers/{specs,plans}/2026-07-30-*`
