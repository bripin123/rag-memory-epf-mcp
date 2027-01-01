# Updating rag-memory-epf-mcp

Runbook for version-update reliability (introduced in v3.6).

## Which version is actually running?

`@latest` in your MCP config does **not** guarantee the newest version. Three
independent reasons:

1. **Process lifetime** — MCP servers are spawned when the CLI starts. A new
   version is only picked up after you restart the CLI (or reconnect via
   `/mcp`). Editing config mid-session has no effect on the running server.
2. **npx cache fallback** — if the npm registry is unreachable, npx runs the
   cached copy.
3. **dist-tag re-resolution caching** — npx may reuse a previously resolved
   `@latest` for a while (known npm CLI behavior family).

**Check what is actually running** (v3.6+):

- Startup banner on stderr: `rag-memory-epf-mcp vX.Y.Z | node vN | model ... | cache ... | db ...`
- `getKnowledgeGraphStats` → `server.version`, plus `server.model_state`,
  `server.reconciliation_state`, and provenance `coverage`.

**Deterministic updates**: `npm i -g rag-memory-epf-mcp` and point the config
launcher at the `rag-memory-mcp` bin directly (the framework bootstrap
preserves this customization).

## Runtime requirements

- Node **>= 24** (`engines` + a runtime check at boot). Limitation: on very old
  Node the native imports (better-sqlite3 etc.) may fail before our version
  check prints its message.
- Embedding dims are fixed at 1024 (bge-m3). Other dims fail fast by design.

## The model cache moved in v3.6 (and why that matters)

- **Pre-3.6**: the bge-m3 model (~1.2GB) was cached *inside the package
  directory*, which lives inside the npx version slot → **every engine version
  bump re-downloaded the model**.
- **v3.6+**: the model lives in a version-independent user cache:
  `RAG_MEMORY_MODEL_CACHE_DIR` → `$XDG_CACHE_HOME/rag-memory-epf-mcp` →
  macOS `~/Library/Caches/rag-memory-epf-mcp` / Linux `~/.cache/…` /
  Windows `%LOCALAPPDATA%\rag-memory-epf-mcp`.
- First v3.6 boot downloads once into the new location (in the background —
  the server is usable immediately in FTS mode). Old package-internal caches
  are not migrated; they disappear with their npx slots.
- **Cleaning `~/.npm/_npx` no longer touches the model cache.** Do not delete
  the cache directory above unless you intend to re-download.

## Boot modes (v3.6)

`RAG_MEMORY_EMBEDDINGS` = `lazy` (default) | `eager` | `off`

- `lazy` — MCP connects instantly and the model stays out of memory until
  something needs it. A search or write that needs it waits for it (about 2.5 s
  on a warm disk) and still runs the vector path. After
  `RAG_MEMORY_MODEL_IDLE_MS` (default 180000, `0` = keep it resident) without
  use it leaves memory; `model_state` then reads `idle`, which is normal.
  If the model files are not on the machine yet they are fetched in the
  background from boot, and until they arrive — or if loading really fails, or
  a caller has waited 45 s — search answers from FTS5 and says so
  (`search_mode` / `degradation_reason`) and writes report `queued`.
- `eager` — pre-3.6 behavior: boot waits for the model (and provenance
  reconciliation) before connecting, and the model stays resident.
- `off` — never loads the model. Zero download, FTS5-only, permanently.
  Responses report `embedding_status: "disabled"` (not `"queued"` — nothing
  will backfill in this mode).

`RAG_MEMORY_TRUST_LEGACY_VECTORS=1` — only relevant if you run a custom
`EMBEDDING_MODEL`: v3.6 refuses to grandfather pre-existing vectors under a
custom model config unless you opt in (they are re-embedded instead).

If you EVER ran a custom `EMBEDDING_MODEL` against a DB and later switched
back to the default, the stored vectors cannot be attributed reliably. Run
`embedAllEntities` and re-sync your documents to rebuild them.

## Rollback caveats

- v3.6 applies schema migration 12 (provenance columns/tables) to each project
  DB on first boot. Older engine versions ignore the new columns — but they
  also do not maintain them.
- **Never run a pre-3.6 and a v3.6 server against the same project DB at the
  same time.** Restart per project, one at a time.

## Fleet rollout

- Roll out machine-by-machine, restarting CLIs sequentially (the shared model
  cache uses a cross-process download lock; sequential restarts avoid lock
  contention entirely).
- Concurrent servers: measured 2026-07-18 on the reference machine — 7 idle
  MCP server processes coexist (idle servers swap out to a few MB RSS). Each
  server that actually loads the model needs bge-m3 fp16 resident memory
  (~1.5–2GB while active). `lazy` servers hold it only while in use and for
  the idle period after; several servers searching at the same moment still
  each hold their own copy. After an unload a process stays above a
  model-less server (measured 2026-11-09, macOS: about 0.55 GB idle, against
  about 2 GB resident before, and 0.13-0.2 GB with `RAG_MEMORY_EMBEDDINGS=off`).
  When restarting many CLIs at once, the shared cache download happens once
  (lock).

## Shutdown semantics

SIGTERM/SIGINT close the MCP transport, settle in-flight work (bounded, 5s),
close the database cleanly, and exit naturally. One documented exception: if a
model download/load is still pending after the settle deadline (the fetch
cannot be aborted through transformers.js), the process performs a bounded
exit **after** the database is closed — data is never at risk, but if the load
happened to be inside native session construction you may see an abrupt
runtime message on termination.

**Stuck download lock recovery**: if a waiter times out it reports the lock
path and holder pid (e.g. `.download-<key>.lock`). Verify the holder process
is genuinely gone or hung (`ps -p <pid>`), then remove the lock file manually;
the next start becomes a clean download owner.

**stdin EOF (v6.4.8)**: when the host closes stdin, the server runs the same shutdown
once active tool calls have finished and queued output has been written. An idle
server exits immediately.

## v6.5.1 (schema v14, unchanged): shorter tool descriptions

Nothing to do. Tool names, arguments and results are the same as in v6.5.0. The new descriptions appear when the
MCP server starts again, for example in a new session.

## v6.5.0 (schema v14, unchanged): correct, retract and purge require `old_text`

**The way you call three tools changes.** No migration and no re-embedding, but every stored prompt or procedure that
calls `correctObservation`, `retractObservation` or `purgeObservation` has to be updated together with the engine. This
version refuses calls without `old_text`; an older engine refuses `old_text` as an unknown argument. Restart the MCP
client so that it loads the new version and its tool schema.

```json
{"observation_id": "…", "old_text": "listens on port 80", "content": "The server listens on port 81", "reason": "verified"}
{"observation_id": "…", "old_text": "listens on port 80", "reason": "the server is gone"}
{"observation_id": "…", "old_text": "listens on port 80", "confirm": "PURGE"}
```

- `old_text` is a piece of the line you mean. Write it from the statement you want to change, not by copying the row a
  lookup returned. If the lookup returned the wrong row, its own text can pass the check.
- The call is refused, and nothing changes, when that line does not contain `old_text` or, unless `whole_line` is true, when
  another line of the entity contains it too. Use more words.
- Correct and retract compare the active observations. Purge compares every revision, past and retracted ones included, so
  the words also have to tell the revisions of one line apart.
- If the line has no words of its own (it is identical to another line, contained in a longer one, or blank), pass its whole
  text exactly as `getObservationHistory` returns it, with the leading `[date]`, and add `"whole_line": true`. Between
  identical lines, `observation_id` decides.
- Case, spacing and line breaks count. Composed and decomposed text (NFC/NFD) match each other, unless `whole_line`
  is true.
- `old_text` needs at least one letter. Blank text, punctuation, numbers or a date alone are refused without `whole_line`.
- Words shared by two lines point to one line once another session has changed the other. Read the reply.

Replies:

- Correct: `{observation_id, replaced: {observation_id, content}}`. If `replaced` is not the line you meant, correct the new
  `observation_id` back to that text. Text without a leading `[date]` gets today's.
- Retract: `{observation_id, status, content}`. `restoreObservation` undoes it.
- Purge: `{purged, revisions: [{revision_no, status}]}`, oldest first. The erased text is not repeated. There
  is no undo.

To go back, pin `rag-memory-epf-mcp@6.4.11` and remove `old_text` and `whole_line` from the calls. The database needs no
change.

## v6.4.11 (schema v14, unchanged): pick observations from a long history

No migration and no re-embedding. Restart the MCP client so that it loads the new version and its tool schema.

To find the observation to correct on an entity with many observations:

```json
{"entity_name": "My Project", "status": "active", "contains": "Status:", "limit": 1}
```

- `status` is one of `active`, `provisional`, `superseded`, `retracted`.
- `contains` is a case-sensitive piece of the text. `%` and `_` are plain characters.
- `limit` counts observations, not revisions. Add `status: "active"` to get one revision for each.
- An older engine rejects these inputs as unknown arguments instead of ignoring them.

To go back, pin `rag-memory-epf-mcp@6.4.10`. The database needs no change.

## v6.4.10 (schema v14, unchanged): Korean word forms in document search, optional search scope

Restart the MCP server to pick up the new code. A v14 database needs no conversion and no
re-indexing. Only the way a query is turned into a full-text expression changed.

What you may notice:

- Korean queries return different document chunks than 6.4.9. On one 13,722-chunk Korean and
  English database, the expected chunk was in the top 10 for 64 of 75 questions, up from 51.
  14 questions entered the top 10 and 1 left it. Of the questions found by both versions,
  11 rank higher and 4 rank lower. If you keep fixed test questions, compare them.
- A noun that ends in a syllable that is also a particle can match extra chunks. `재정의` also
  finds chunks that start a word with `재정`. There is no dictionary behind this rule.
- `hybridSearch` has a new optional `scope`. Documents whose front matter lacks a requested
  field are left out and counted in `scope.missing_documents`. It narrows retrieval and is not
  an access control.

## v6.4.9 (schema v14, unchanged): open on first use, close when idle

Restart the MCP server to pick up the new code. A v14 database needs no conversion.

The server no longer holds the database while idle. It opens the file on the first
valid tool call and closes it 500 ms after the last one, once background work has
finished and the WAL is empty. This lets a sync client such as Google Drive replace the
file between calls. In our tests on macOS, a file held open when a new version
arrived stopped syncing and stayed stopped after the handle was released.

What you may notice:

- Startup no longer reports a database problem. The first tool call does.
- The first call after a pause takes a little longer because the file is reopened.
- A long tool call, indexing run or backfill still holds the file while it runs. Do not
  use the same database on two machines at once, and let the sync finish before switching.

`RAG_MEMORY_DB_IDLE_MS` changes the interval in milliseconds, and `0` keeps the handle open
as in earlier versions. `RAG_MEMORY_DB_OPEN_CHECK` is optional. See the README before using it.

## v6.4.8 (schema v14, unchanged): concurrent startup, migration backup, exit on stdin EOF

Restart the MCP server to pick up the new code. A v14 database needs no conversion.

If several clients open an older database with this release, one server applies the
pending migrations and the others skip the steps it completed. A populated database
gets one recovery point, written by the server that migrates. All pending migrations
run in one transaction, so a failed step leaves the database at its previous version.
A write that lands while the backup is taken is detected: the server takes a new
backup, up to twice, and then refuses with `database changed during backup`. If you
see that message, pause writes to that database and restart the server. This replaces
the silent gap described under "One process per database while migrating" below.

A forced stop during a migration can leave a temporary file named
`<db>.bak.partial-<pid>-<uuid>` next to the database. Once every server using that
database has stopped, you can delete it. Keep the recovery points:
`<db>.v<version>.bak` and its `.1` and `.2` siblings.

Closing stdin lets active tool calls finish and their replies be written before the
server exits. There is no time limit on that wait. If a call hangs, send a termination
signal such as `SIGTERM` (POSIX).

## v6.4.7 (schema v14, unchanged): identity checks and concurrent writes

Restart the MCP server to pick up the new code. No database conversion is required.
Use the exact stored spelling of entity names, including case and punctuation. If an
operation reports an identity collision, check the name and ID before retrying.
The engine does not split records that were already merged. A graph import that
references existing observations or relationships must supply the original entity
rows with their IDs and names, plus the referenced roots and revisions. Verify old
exports on a separate copy before importing. A rejected write has not been confirmed.
If a writer times out, re-read the current state before deciding whether to retry.

## v6.4.6 (schema v14, unchanged): starting the engine leaves the database file unchanged

**What changes for an existing database.** Nothing is migrated and nothing is re-embedded. Up to 6.4.5 every boot
advanced the `embedding_profiles` counter in `sqlite_sequence` without adding a row, so the file bytes changed even
when no tool was called; that counter keeps the value it has reached and no longer moves on boot. A setup that
compares the whole-file hash of one database across two machines stops seeing a session that was only opened and
closed as a write. An engine that is already running keeps the old behaviour until it restarts on 6.4.6, and the
first boot on 6.4.6 no longer changes the file.

## v6.4.5 (schema v14, unchanged): embedding model in memory only while used

**What changes for an existing database.** Nothing is migrated and nothing is re-embedded. What changes is the engine
process in `lazy` mode (the default): the model is no longer loaded at boot, the first search or write that needs it
loads it and waits, and it leaves memory after `RAG_MEMORY_MODEL_IDLE_MS` (default 180000) without use, so
`model_state` normally reads `idle`. Set `RAG_MEMORY_MODEL_IDLE_MS=0` or `RAG_MEMORY_EMBEDDINGS=eager` to keep it
resident. An engine that is already running keeps the old behaviour until it restarts on 6.4.5.

## v6.4.4 (schema v14, unchanged): real cosine similarity in default search, chunk orphan vectors cleaned

**What changes for an existing database.** Nothing is migrated and nothing is re-embedded. On the first reconciliation
after start, searchable chunk vectors that have no metadata row are deleted (the count shows as
`coverage.chunk.orphan_vectors` before, 0 after). Similarity numbers shown by `searchNodes` and the default
`hybridSearch` change to real cosine values; their order does not. `useGraph: true` and summaries-on results stay as in
6.4.3. An engine that is already running keeps the old behaviour until it restarts on 6.4.4.

## v6.4.3 (schema v14, unchanged): vector slots rewritten in place, idle rebuild, searchable-only coverage

**What changes for an existing database.** Nothing is migrated and nothing is re-embedded. Re-embeds stop leaving empty
vector slots. On the first idle check after start (about 60 s quiet, then at most every 10 min) a table with many empty
slots or with damaged slots is rebuilt once in place (rowids and vector bytes kept, verified before commit); the DB file
does not shrink until a VACUUM (`scripts/rag-maintenance/compact-vectors.mjs` in the framework does build + VACUUM).
Coverage may now report a few `missing` vectors that 6.4.2 counted as embedded (invisible validity-0 rows); the backfill
fills them. `server.vector_slots` shows the state. An engine that is already running keeps the old behaviour until it
restarts on 6.4.3.

## v6.4.2 (schema v14, unchanged): CPU memory arena off, transformers 4.3.2

**What changes for an existing database.** Nothing is migrated and nothing is re-embedded (the embedding profile —
model, revision, dtype, dimensions, pooling, normalize — is unchanged). The model cache is reused as is. What changes
is the engine process: after a long embedding it returns to about 2-3 GB instead of holding about 8 GB. An engine that
is already running keeps the old behaviour until it is restarted on 6.4.2. Details: README changelog.

## v6.4.1 (schema v14, unchanged): evidence-backed relationship chunks (opt-in), KG lifecycle fixes, faster oversize split

**What changes for an existing database.** Nothing is migrated and search defaults are unchanged (the 113-query
parity run on a frozen real project database returned the same ids, scores and field types as 6.4.0). Documents
chunked from now on are stamped `fallback=cp-window-N`; documents stamped `cp-exact-N` by 6.4.0 stay current format
and an unchanged-content sync does not re-chunk them. KG chunks for a deleted relationship or a changed cited source
now leave search in the same transaction. **`importGraph` now refuses non-string document ids and
observation-source ids** (the whole import, nothing written) — a dump produced by `exportGraph` uses string ids.
Details: README changelog.

## v6.4.0 (schema v14, unchanged): `hybridSearch` default = rank fusion, summaries opt-in

(Published first as `6.4.0-rc.1` on the `next` dist-tag; promoted to `latest` after the published artifact passed a
canary against a backup copy of a real project database — see the README changelog for what was checked.)

**What changed.** (1) The per-result summary path runs only with `RAG_MEMORY_SEARCH_SUMMARIES=on` (it used to
run unless the variable was `off`; `off` still means off). (2) With summaries off and `useGraph: false` — the
default call — results are ranked by reciprocal rank fusion of the vector list and the FTS5 list:
`relevance_score = 1/(60 + vector rank) + 1/(60 + FTS rank)`, a list a chunk is absent from contributes 0.
Healthy-path candidate gathering and depth are unchanged. If vector search fails after an earlier query variant
succeeded, the call now discards those partial vector candidates and returns a true FTS-only result (the previous
version could keep them while reporting `fts-only`). `summaries=on` or `useGraph: true` keep the 6.3.2 formula
(`max(vector_similarity, summary relevance) + graph boost + FTS term`) unchanged.

**Why.** Measured 2026-10-03 on the frozen eval snapshots (spec `specs/changes/search-fusion-rrf/proposal.md`):
the summary path embedded ~400 sentence fragments per search (median 121 s) and its unbounded context boost let
vector-0 chunks take rank 1 (known-item hit@1 9/10 with summaries off vs 4/10 on). With summaries off, a chunk
found only by FTS scored at most 0.0164 against ~0.4-0.6 for every vector candidate, so exact-identifier
queries surfaced their target in the top 10 for 7/20 queries although FTS ranked it first for 17/20. Rank fusion:
18/20, and worse than the old formula on 0 of 203 queries across three corpora.

**Query input (same release).** With the default model (bge-m3) queries are embedded as raw text; a custom
`EMBEDDING_MODEL` keeps the previous query instruction (the evidence below is for bge-m3 only). Up to 6.3.2 the loader prepended the bge-v1.5
instruction `Represent this sentence for searching relevant passages: ` to every query (hybridSearch, searchNodes,
graph seeds) while stored vectors were embedded without it; the bge-m3 model card says the model needs no query
instruction. Measured on the frozen snapshots: hybridSearch paraphrase hit@10 7 -> 9 / 20 and MRR 0.217 -> 0.275,
identifier hit@1 7 -> 8, known-item unchanged on hub / uap and hit@1 +1 on hal; searchNodes known-item (40 entities per
corpus) hit@10 unchanged, hit@1 -1 / -1 / +1. No re-index: only query vectors change; rolling back means a restart.
`server_meta.query_prefix_version` is a diagnostic marker written at init (2 = raw queries with the default model,
1 = instruction); it does not prove what the last query used.

**What a caller notices.** On the default call `relevance_score` is a rank score — at most 2/61 ≈ 0.0328, no lower
bound (a chunk in one list at rank r gets 1/(60+r)), comparable only within one call; do not threshold it against
old values or across queries/modes. `vector_similarity` and `fts_boost` keep their meaning. `content_summary`
/ `key_highlight` are preview slices unless summaries are turned on. The fragment-summary work is gone from default
searches: measured query-cached medians were 20 / 10 / 6 ms on the frozen hub / uap / hal runs; with the query
embedding cache cleared before every call (one Mac, final build) medians were about 220 / 228 /
203 ms (max 888 ms). Other machines and corpora are unmeasured — this is not a universal millisecond guarantee. With
`useGraph: true` and the variable unset, summaries are now off; set `RAG_MEMORY_SEARCH_SUMMARIES=on` to reproduce
the previous summary-enabled graph path.

**Fleet rollout.** No migration. Recommended like v5.3.0: publish an rc on the `next` dist-tag first, run it
against a real project database (identifier query + known-item probe), then promote to `latest`.
Regression locks: `test/search-fusion-rrf.test.mjs`, `test/search-summaries-off.test.mjs`, and
`test/graph-context-explain.test.mjs` (legacy path byte-identical with summaries on).

## v5.3.0 (schema v14, unchanged): `hybridSearch` graph re-ranking is opt-in

**What changed.** `useGraph` defaults to `false` (was `true`) — in the manager signature, the tool JSON
schema, the zod schema (`validateToolArgs` fills `false`) and the MCP dispatch (`=== true`). Nothing else
in the scoring path moved: `useGraph: true` runs exactly the pre-5.3 graph boost.

**Why.** Measured 2026-08-17 on three real corpora (self-retrieval, usable samples 120/117/120, summaries
off): with the additive graph boost on, the known-item chunk got WORSE in 46/49/52 samples and BETTER in
3/2/0 (paired sign test p < 7e-11 per corpus); 106 targets fell out of the top-10 entirely. Reproduced on
the summaries-on product path (HAL, 20 paired samples: hit@1 10→7, hit@5 18→13). Only query-matched or
connected entities score, but the per-entity boost (0.5^i decay, cap 0.4) saturates fast, so heavily-linked
chunks can outrank the exact chunk even at `vector_similarity` 0. This is a reversible harm mitigation, not
a validated graph improvement — the graph's role (candidate generation vs. re-ranking, explicit mode) is
still open and will be decided on a graph-required query suite. Note that `useGraph: true` does not add
candidates (it re-orders the vector/FTS pool): for relationship exploration use `openNodes` → `getNeighbors`.

**Fleet rollout.** No migration, no schema change. Published first as `5.3.0-rc.1` on the `next`
dist-tag (omitting an argument changes behavior, so it got a canary before `latest`): the published rc was
installed fresh and run against a real project database — default call had no `graph_boost` and matched
explicit `useGraph:false`, the known-item probe returned the right chunk at rank 1, opt-in `true` kept
`graph_boost`, schema/MCP defaults read `false` — then `5.3.0` was published to `latest`. A caller that
relied on graph re-ranking by default must now pass `useGraph: true`. Callers that already choose per query
see no change. Regression lock: `test/search-graph-default.test.mjs`.

## v5.1.0 (schema v14, unchanged): destructive-replace reporting + `excludePattern`

**What changes on upgrade**: nothing you have to do. No migration, no schema
change, no re-embedding. Both changes are additive — existing calls keep their
arguments and keep working, and the new response fields are extra keys.

**`storeDocument` now says what it destroyed.** It has always deleted the
previous document's chunks, vectors and entity links before writing, but the
response was `{ id, stored: true }`, so a caller replacing a document could not
tell from the return value that anything was removed. It now returns
`{ id, stored, replaced, deletedChunks }`, matching what `syncDocumentFromFile`
already reported. `replaced` is decided by the document row, not the chunk
count — a document that was stored but never chunked still gets overwritten,
and reporting that as a fresh write would be wrong.

**`syncDocumentFromFile` accepts `excludePattern`** (string or array of
strings): regions matching these regular expressions are stripped before
indexing. Previously the only way to leave part of a file out was to read it
yourself and pass the whole edited text through `content`, which defeats the
point of a tool that reads server-side to keep content off the model context.

Three properties worth knowing:

1. **The exclusion happens first**, before hashing and chunking, so
   `content_hash`, the reported `bytes` and the chunk boundaries all describe
   what was actually indexed. Changing only the pattern therefore invalidates
   the dedup gate and re-indexes; it does not silently return `unchanged`.
2. **Patterns are compiled with the dotAll flag**, so one pattern can span
   lines to drop a marked block (`<!-- SECRET -->[\s\S]*?<!-- /SECRET -->`).
   JavaScript has no inline `(?s)`, so without this every such pattern would
   quietly match nothing.
3. **An invalid expression fails the call.** Degrading to "no exclusion" would
   index the whole file while the caller believes it was filtered, and an index
   is a disclosure path — a failed sync is the safer error.

## v5.0.0 (schema v14): chunker c1 + vector reuse

**Breaking**: `chunkParams.overlap` is rejected on BOTH public paths
(`syncDocumentFromFile.chunkParams` and `chunkDocument`) unless omitted or
exactly 0 — chunker c1 has no overlap. `maxTokens` must be a positive integer.
Validation runs before the dedup gate, so invalid params fail even on
unchanged content.

**What changes on upgrade**: nothing, immediately. v14 is schema-only —
`documents.chunking_signature` is added with DEFAULT `legacy-unknown` and no
data row changes, so there is no coverage cliff and no re-embedding storm.
A document transitions to c1 only when its CONTENT changes at sync time
(signature mismatch alone is an observed state, not a trigger). The first
sync of an edited document pays a cold transition (old BPE chunk texts rarely
match c1 boundaries); every later sync reuses vectors for unchanged text.

**Observability**: `getKnowledgeGraphStats().chunking = { current, legacy,
unknown, default_signature }` — mutually exclusive, sums to `documents`. The
framework's /start Step 5a reads this response.

**Rollback caveat (v14)**: `rollbackMigration` drops the column and returns
`semanticRollback: false` plus a warning — chunk boundaries produced by c1
are NOT restored (they read fine on v13 code). Data restore path = the
pre-migration backup snapshot.

**Manual links**: full replacement re-derives `chunk_entities`; a link made
via `linkEntitiesToDocument` that is not reproducible from body literals or
`entityNames` is not preserved (true before v5 too). New in v5: primary
entity names are also linked by document-level occurrence ranges, so a name
cut across a chunk boundary still links to the intersecting chunks
(overlap used to absorb this; c1 has none).

**Fleet prerequisite before releasing/upgrading**: audit every deployment's
`schema_migrations` for occupied slots `>= 14` — pending migrations are
selected by MAX(version) arithmetic, so an experimental slot silently skips
the real v14 (this is exactly how code-v8 never ran in production).

**Diagnostic env (v5)**: `RAG_MEMORY_SEARCH_SUMMARIES=off` disables the per-result
sentence-similarity summaries in `hybridSearch` (which embed every sentence of every
candidate — 100+ inferences, 90-120s cold per search, measured). Off = preview-slice
summaries, the internal summary relevance is 0 (the response's `relevance_score` is still the final score) and
ranking rests on vector similarity + boosts. **Superseded by the next
release: summaries are off by default and opt-in with `=on`** (see the section above). The 3-arm release
harness sets this uniformly across all arms.

## v3.6 breaking response changes

1. `hybridSearch` returns an envelope: `{results, search_mode, model_state,
   coverage, degradation_reason?}` (per-item `search_mode` removed).
2. `deleteObservations` returns `{results: [{entityName, deleted,
   embedding_status}], total_deleted}` instead of a success string.

All other tools are additive (`embedding_status`, `endpoint_embedding_status`,
stats `server` block). Error responses now set `isError: true`; embedding-gate
errors are structured: `{code: "MODEL_NOT_READY" | "EMBEDDINGS_DISABLED",
state, retry_after_ms?, message}`.

## v4.0: migrating to schema v13 (observation lifecycle)

### One process per database while migrating

The migration runs during `initialize()`, before `server.connect()`, so within a
single server there is no writer to race. **Two servers opened on the same database
file at once are not supported**, and the migration window is where that matters:
a commit landing between the backup and the migration is included in the migration
but not in the recovery point, so restoring would lose it. This is not enforced by
a lock — the deployment model is one server per project (`DB_FILE_PATH` per
project's `.mcp.json`), and the rollout below preserves that. If you have arranged
something else, stop the other process before upgrading.

Since v6.4.8 a commit landing in that window is detected instead of silently missing
from the recovery point. See the v6.4.8 section above.

### Recovery points

Before applying anything, the server writes a snapshot next to the database:
`<db>.v<current>.bak`. It uses the SQLite Online Backup API, not `VACUUM INTO`,
because VACUUM may renumber the ROWIDs of tables without an explicit
`INTEGER PRIMARY KEY` — `entities` is such a table and `entities_fts` indexes it by
ROWID, so a renumbered snapshot would pass `quick_check` and still fail FTS queries
once restored. Every snapshot is verified before it is published: page-level
`quick_check`, plus FTS5's own `integrity-check` on each full-text index.

**An existing snapshot is never overwritten.** A second attempt writes `.bak.1`, a
third `.bak.2`. Every file in that rotation was taken before any schema change, so
each one is a valid pre-migration snapshot on its own — nothing has to prove which
one matches the live database.

To restore: stop the server, move the live database aside, copy the snapshot into
its place, and start again. The engine will re-apply the migration.

### Recovery-point slots are full

If all three slots are taken, the server refuses to migrate and exits before it
connects. **In an MCP client this looks like the server being unavailable**, and the
explanation is only on stderr — check the client's MCP log for a line beginning
`migration refused:`.

The slot count is a circuit breaker for one schema version, not a disk quota (each
version has its own set), and the files in it are not necessarily failed attempts —
an unrelated or stale `.bak` occupies a slot just the same. Look at what is there,
move aside what you do not need, and start the server again. Nothing is deleted for
you: a recovery point is never removed automatically.

### Rollout

Canary one project, then three of different sizes, then the rest. At each step,
confirm after the first boot:

- the MCP log shows `backup <path>` followed by `Migration 13 applied successfully`
- `getMigrationStatus` reports version 13
- a search still returns results (`searchNodes` on a term you know exists)
- `getObservationHistory({entity_name: "<some entity>"})` returns its roots

Then kill the server mid-run and restart it once, to confirm a restart resumes
rather than refusing.
