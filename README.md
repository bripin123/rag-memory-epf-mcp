# rag-memory-epf-mcp

[![npm version](https://img.shields.io/npm/v/rag-memory-epf-mcp)](https://www.npmjs.com/package/rag-memory-epf-mcp)
[![npm downloads](https://img.shields.io/npm/dm/rag-memory-epf-mcp)](https://www.npmjs.com/package/rag-memory-epf-mcp)
[![GitHub license](https://img.shields.io/github/license/bripin123/rag-memory-epf-mcp)](https://github.com/bripin123/rag-memory-epf-mcp/blob/main/LICENSE)
[![Platforms](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-blue)](https://github.com/bripin123/rag-memory-epf-mcp)

A **project-local RAG memory** MCP server — knowledge graph + multilingual vector search + FTS5 full-text search, all in a single SQLite file per project.

## Key Features

- **Project-local isolation** — each project gets its own `.memory/rag-memory.db`. Multiple projects run simultaneously without interference.
- **Hybrid search** — vector similarity (bge-m3, 1024-dim) + FTS5 BM25 keyword matching (RRF-fused). Knowledge-graph re-ranking is an **opt-in legacy/experimental** signal since v5.3.0 (measured to hurt known-item retrieval)
- **100+ languages** — Korean, Chinese, Japanese, Arabic, and more. Cross-lingual search works out of the box.
- **Graph re-ranker (opt-in)** — per-entity geometric decay (0.5^i) with a hard cap 0.4; the cap bounds the boost but was measured (2026-08-17) to let heavily-linked chunks saturate it and outrank the exact chunk — hence off by default
- **38 MCP tools** — knowledge graph CRUD, observation lifecycle (correct / retract / history), document pipeline, hybrid search, multi-hop traversal, graph analytics (centrality / community detection / structure), export/import, temporal queries
- **Observations that hold their history** — corrections supersede instead of overwrite, search returns only current facts, and every revision keeps its provenance
- **Structure-anchored chunking (c1, v5)** — boundaries anchor to markdown structure (fence-aware, H1–H4 first, block-greedy, exact-token fallback), so editing the top of a file no longer re-embeds the whole document: unchanged text reuses its stored vectors at sync time. Chunk offsets are Unicode codepoints, language-neutral across SQL `substr`, Python slicing, and JS `[...str]` iteration; a publish-time invariant gate locks the gap-free partition. `overlap` is retired (omit or 0).
- **SQLite optimized** — WAL mode, 32MB cache, FTS5 triggers, 7 indexes; mmap is opt-in (`RAG_MEMORY_MMAP_SIZE`, default 0 since 6.3.0 — see Environment Variables)
- **MCP SDK 1.27.1** — Tool Annotations (readOnly/destructive/idempotent), latest protocol 2025-11-25

## Quick Start

```json
{
  "mcpServers": {
    "rag-memory": {
      "command": "npx",
      "args": ["-y", "rag-memory-epf-mcp@latest"],
      "env": {
        "DB_FILE_PATH": "/path/to/your-project/.memory/rag-memory.db"
      }
    }
  }
}
```

Place this `.mcp.json` in each project folder with its own `DB_FILE_PATH`. Each project maintains completely isolated memory.

## Tools (38)

### Knowledge Graph (7)
| Tool | Description | Annotation |
|------|------------|------------|
| `createEntities` | Create entities with observations and types (upsert) | idempotent |
| `createRelations` | Establish relationships between entities | idempotent |
| `addObservations` | Add contextual information to entities (dedup) | idempotent |
| `updateRelations` | Update relationship confidence and metadata | idempotent |
| `deleteEntities` | Remove entities and relationships | destructive |
| `deleteRelations` | Remove specific relationships | destructive |
| `deleteObservations` | **Deprecated** soft-retract shim — see Observation Lifecycle | destructive |

### Observation Lifecycle (7)
| Tool | Description | Annotation |
|------|------------|------------|
| `correctObservation` | Supersede a revision with corrected text, keeping the old one. `old_text` must match only that line, or be its whole text with `whole_line` | |
| `retractObservation` | `active` → `retracted` (hidden from search, kept in history). Takes the same `old_text` | |
| `restoreObservation` | `retracted` → `active` | |
| `approveObservation` | `provisional` → `active` | |
| `declineObservation` | `provisional` → `retracted` (reason required) | |
| `purgeObservation` | Physically delete a revision and its successors (`confirm='PURGE'`). `old_text` must match only that revision | destructive |
| `getObservationHistory` | Every revision, status, provenance and event | read-only |

### Document Pipeline (9)
| Tool | Description | Annotation |
|------|------------|------------|
| `storeDocument` | Store documents with metadata. Replacing an existing document reports what it destroyed: `{ replaced, deletedChunks }` | idempotent |
| `chunkDocument` | Create text chunks with configurable parameters | — |
| `embedChunks` | Generate 1024-dim embeddings + auto-link entities | idempotent |
| `embedAllEntities` | Batch embed all entities (32 parallel) | idempotent |
| `extractTerms` | Extract potential entity terms | — |
| `linkEntitiesToDocument` | Link entities to chunks where they actually appear (text-matched) | idempotent |
| `deleteDocuments` | Remove documents and associated data | destructive |
| `listDocuments` | View all stored documents | readOnly |
| `syncDocumentFromFile` | One-call server-side sync: reads file + delete/store/chunk/embed/link, content stays off model context. Atomic (embed-first transaction swap) + `content_hash` dedup (skips unchanged files). `excludePattern` strips regions before indexing, and the hash follows the stripped text so changing the pattern re-indexes | idempotent |

### Search & Retrieval (9)
| Tool | Description | Annotation |
|------|------------|------------|
| `hybridSearch` | Vector + FTS5 BM25, plus an **opt-in** graph re-ranker (`useGraph: true`; default off since v5.3.0). Degrades to FTS5-only (`search_mode`) when the embedding model is down | readOnly |
| `searchNodes` | Semantic entity search with `since`/`until` temporal filtering | readOnly |
| `openNodes` | Retrieve specific entities by name | readOnly |
| `readGraph` | Get complete knowledge graph | readOnly |
| `getNeighbors` | Multi-hop graph traversal (depth 1-5, cycle detection) | readOnly |
| `getDetailedContext` | Get full context for a chunk | readOnly |
| `exportGraph` | Export full graph as JSON (backup) | readOnly |
| `importGraph` | Import graph from JSON (merge or replace) | destructive |
| `getKnowledgeGraphStats` | Knowledge base statistics | readOnly |

To narrow `hybridSearch` to document chunks, pass e.g.
`{"query":"전파하는","scope":{"documentIdPrefix":"wiki-","types":["wiki"],"createdSince":"2026-01-01"}}`.
You can also specify `documentIds` (exact strings) and `createdUntil`. Filters intersect.
Lists accept one or more alternatives. Prefixes are literal and case-sensitive.
Date bounds include both endpoints (YYYY-MM-DD). The engine reads top-level
single-line `type` and `created` values from a closed leading Markdown header at
query time. Only absent keys fall back to `metadata.type` or `metadata.date`.
An invalid or duplicate key counts as missing without affecting its sibling.
Empty scopes and reversed date ranges are rejected before opening the database.
`scope.missing_documents` counts documents within the ID filters lacking one
or more required values, once per document. Coverage still describes the whole
database. Scope narrows retrieval and provides no access control.

### Migration (3)
| Tool | Description | Annotation |
|------|------------|------------|
| `getMigrationStatus` | Check database schema version | readOnly |
| `runMigrations` | Apply pending migrations | idempotent |
| `rollbackMigration` | Revert to a previous schema version | destructive |

### Graph Analytics (3)
| Tool | Description | Annotation |
|------|------------|------------|
| `getGraphMetrics` | Per-entity centrality (degree, betweenness, closeness, pagerank) | readOnly |
| `detectCommunities` | Louvain community detection + modularity score | readOnly |
| `analyzeGraphStructure` | Density, connected components, clustering coefficient | readOnly |

## Document Processing Pipeline

```
storeDocument(id, content, metadata)
  → chunkDocument(documentId, maxTokens)   # overlap retired in v5 (omit or 0)
    → embedChunks(documentId)
       ├── generates vector embeddings for each chunk
       ├── auto-links entities to chunks (word boundary + CJK aware)
       └── returns { embeddedChunks, linkedEntities }
```

## Architecture

```
┌─────────────────────────────────────────────┐
│  MCP Client (Claude Code, Gemini CLI, etc)  │
└──────────────────┬──────────────────────────┘
                   │ stdio (MCP SDK 1.27.1)
┌──────────────────▼──────────────────────────┐
│  rag-memory-epf-mcp                         │
│  ┌────────────┐ ┌─────────────┐ ┌────────┐  │
│  │ Knowledge  │ │ RAG Document│ │ Search │  │
│  │ Graph CRUD │ │ Pipeline    │ │ Engine │  │
│  └─────┬──────┘ └──────┬──────┘ └───┬────┘  │
│        │               │            │        │
│  ┌─────▼───────────────▼────────────▼─────┐  │
│  │  SQLite (WAL mode, per-project file)   │  │
│  │  ├── entities + relationships          │  │
│  │  ├── documents + chunk_metadata        │  │
│  │  ├── chunks (sqlite-vec, 1024-dim)     │  │
│  │  ├── entity_embeddings (sqlite-vec)    │  │
│  │  ├── entities_fts + chunks_fts (FTS5)  │  │
│  │  ├── observation lifecycle (4 tables)  │  │
│  │  └── 13 migrations (auto-applied)      │  │
│  └────────────────────────────────────────┘  │
│                                              │
│  bge-m3 (ONNX, 100+ langs)                   │
└──────────────────────────────────────────────┘
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DB_FILE_PATH` | `rag-memory.db` (server dir) | Path to project-local SQLite database. A **relative** path resolves against the server's working directory (since 6.3.0; before that it resolved against the package install directory, which under `npx` is the npm cache) |
| `RAG_MEMORY_DB_IDLE_MS` | `500` | After the last tool finishes, close only SQLite when background work, transactions and WAL frames have drained. `0` keeps an opened handle attached. This setting is independent of model unloading. |
| `RAG_MEMORY_DB_OPEN_CHECK` | unset | Optional trusted local command as a JSON array of strings, starting with an absolute executable path. The engine appends the absolute database path as one argument before every open, without a shell. See below. |
| `RAG_MEMORY_MMAP_SIZE` | `0` | SQLite `mmap_size` in bytes. **Off by default since 6.3.0** — with mmap on, one writer + two readers on a Google Drive folder (Windows) produced `database disk image is malformed` reads; set e.g. `268435456` to restore the previous behaviour. The applied value is printed in the boot banner (`| mmap <n>`) |
| `EMBEDDING_MODEL` | `Xenova/bge-m3` | HuggingFace model ID for embeddings |
| `RAG_MEMORY_EMBEDDINGS` | `lazy` | Boot mode: `lazy` (connect instantly; the model enters memory when something needs it and leaves after `RAG_MEMORY_MODEL_IDLE_MS`), `eager` (start the model before connecting and keep it resident, reconcile on first database use), `off` (never load the model — FTS5-only, zero download) |
| `RAG_MEMORY_MODEL_IDLE_MS` | `180000` | `lazy` only: unload the embedding model after this many ms without use. `0` keeps it resident |
| `RAG_MEMORY_MODEL_CACHE_DIR` | OS user cache | Version-independent model cache location (see `docs/UPDATING.md`) |
| `RAG_MEMORY_TRUST_LEGACY_VECTORS` | unset | Set `1` to grandfather pre-existing vectors under a **custom** `EMBEDDING_MODEL` (default model configs grandfather automatically) |

### Opening a database

Connecting, probing the protocol, pinging and listing tools leave SQLite closed.
The first valid tool call prepares the schema, profile and vector state. A preparation
failure now reaches the caller as a tool error. Concurrent callers share that attempt.
After 500 ms of inactivity by default, a busy close is deferred and checked
again at the shorter of the configured interval and 500 ms. The 200 ms
checkpoint and model idle timer are independent. After an idle close, the same session can use the database again without reloading
the model. A missing database on reopen is an error. A change in device, inode,
size or modification time triggers full preparation. On Windows or when the
inode is zero, only size and modification time are used. A nonempty WAL
also forces full preparation. Replacing contents while
preserving the compared attributes can go undetected. Use one machine at a time and
confirm synchronization before switching. An idle close cannot prevent a swap
during an active request or repair a mismatched WAL.

For example, a launcher can set `RAG_MEMORY_DB_OPEN_CHECK` to
`["/absolute/path/to/node","/absolute/path/to/check.cjs"]`. Use only a command
you trust. It receives no stdin and must leave stdout empty. Exit 0 allows the open,
1 refuses it, and other codes signal a failed check. Write a short reason to stderr
(one line, at most 1024 UTF-8 bytes). Output above 4096 bytes on either stream,
a timeout of 20 seconds or an invalid command prevents the open. The caller can
retry after correcting the cause. With no command set, the engine skips the
external check. Older engines ignore these options.

## Changelog

### v6.5.1 (2027-01-01)

- **Shorter tool descriptions.** The `tools/list` answer goes from 99.8 KB to 32.3 KB, so an agent spends fewer tokens to find and call a tool. All 38 tools stay, with the same names, arguments, annotations and results, and the same schema v14. Nothing has to change on the caller's side.
- **Fixed:** the old descriptions disagreed with the code in places. `deleteObservations` retracts lines and keeps their history. `createEntities` adds lines to an entity that already exists. `createRelations` creates missing endpoints. `syncDocumentFromFile` skips replacement when the content is unchanged, even if the metadata or chunk settings differ.
- **Fixed:** the advice after `importGraph` is to index the restored text with `chunkDocument` and `embedChunks`. Reading the file again with `syncDocumentFromFile` can overwrite what was just restored.
- Arguments without a description of their own no longer carry a generated label such as `name parameter`.

### v6.5.0 (2026-12-31)

- **Breaking: three calls need a new argument.** `correctObservation`, `retractObservation` and `purgeObservation` now require `old_text`, words from the line you mean. Stored prompts and procedures that call them have to change together with the engine: this version refuses the old calls, and older versions refuse `old_text`. The error for an old call says what to add.
- **Why:** any valid `observation_id` used to be accepted. A correction meant for one line replaced the line before it, without an error, and the wrong line stayed active for five months.
- The call is refused, and nothing changes, when the line named by `observation_id` does not contain `old_text` or, unless `whole_line` is true, when another line of the same entity contains it too. Correct and retract compare the active observations. Purge compares every revision, because it can erase past ones and has no undo.
- A line identical to another, or contained in a longer one, is reached by passing its exact whole text and `whole_line: true`.
- Composed and decomposed text (NFC/NFD) match each other, except with `whole_line`. Case, spacing and line breaks count.
- **Fixed:** purge looked up the revision chain before taking the write lock, so an import running at the same moment could redirect it to another line.
- **Added:** replies show what was hit. Correct returns `replaced` with the old line, retract returns the `content` of the retracted line, and purge lists the number and status of each erased revision. Purge leaves the text out, so erased private text does not come back through the reply.
- `restoreObservation`, `approveObservation`, `declineObservation` and `deleteObservations` are called as before. Database schema remains v14 and the tool count stays at 38. See [updating](docs/UPDATING.md).

### v6.4.11 (2026-12-31)

- **Added:** `getObservationHistory` accepts optional `status`, `contains` and `limit`. They return only the matching revisions, plus `matched_roots`, the number of matches before the limit. On an entity with about 860 observations the reply fell from about 1.5 million characters to about 1,600, so the `observation_id` to correct can be found without reading the database file. `limit` keeps the most recently recorded observations; it compares actual times, and equal times are decided by position, which survives an export and import into a new database.
- Calls without these inputs return exactly what they did before. Database schema remains v14 and the tool count stays at 38. See [updating](docs/UPDATING.md).

### v6.4.10 (2026-12-28)

- **Changed:** Korean words in a query now also match other forms of the same word in document text. `전파하는` finds chunks that contain `전파`, and decomposed (NFD) Hangul or words wrapped in punctuation are normalized first. Known endings are removed without a dictionary, so a noun whose last syllable looks like a particle can match a few extra chunks. Queries without Hangul and entity name search behave as before.
- **Added:** `hybridSearch` accepts an optional `scope` (`documentIds`, `documentIdPrefix`, `types`, `createdSince`, `createdUntil`). It filters candidates before ranking and reads `type` and `created` from the Markdown front matter, falling back to stored metadata only when a key is absent. Omitting `scope` searches everything, as before.
- **Fixed:** The first statistics call and background checks on a large database no longer rescan every vector slot for each row, which held the database open for several seconds.
- Database schema remains v14. The tool count stays at 38, and `scope` is the only new input. See [updating](docs/UPDATING.md).

### v6.4.9 (2026-12-27)

- **Changed:** The server opens the database on the first valid tool call instead of at startup. Connecting, pinging and listing tools no longer touch the file, and a preparation failure now reaches the caller as a tool error.
- **Changed:** After 500 ms without a tool call the server closes SQLite once background work and the WAL have drained, and reopens it on the next call. The process, the session and the loaded model stay. A sync client can then replace the file between calls. Each reopen adds a short delay. Set `RAG_MEMORY_DB_IDLE_MS=0` to keep the handle open as before.
- **Added:** `RAG_MEMORY_DB_OPEN_CHECK` runs a trusted local command before every open and refuses the open when it fails.
- **Fixed:** Opening an initialized database no longer rewrites unchanged metadata. A database file that disappears while closed is reported instead of being created empty. A reopen after an I/O error waits for running calls to finish. See [updating](docs/UPDATING.md).
- Database schema remains v14 and the 38 tool contracts are unchanged.

### v6.4.8 (2026-12-24)

- **Changed:** Several MCP servers can start against the same database at once. A busy SQLite WAL switch is retried, and each pending migration is applied once.
- **Changed:** Only the server that upgrades a populated database publishes a recovery point. All pending migrations run in one transaction and roll back together on failure. If the database changes while the backup is taken, the server takes a new backup up to twice before refusing the migration. See [updating](docs/UPDATING.md).
- **Changed:** When stdin closes, the server finishes active tool calls and flushes queued output before exiting. An idle server exits immediately and cancels a pending wait for the model download lock.
- The test suite now also runs on Windows. CI still runs on macOS. Database schema remains v14 and the 38 tool contracts are unchanged.

### v6.4.7 (2026-12-22)

- **Changed:** Exact entity and relationship identities are checked before mutations. Conflicting names that map to the same ID now fail instead of targeting a different record. Imports that reference history or relationships must include the corresponding source identities. See [updating](docs/UPDATING.md).
- Observation changes and vector writes reserve the SQLite writer before reading state. This avoids a lock upgrade failure when adding and retracting observations concurrently. A busy writer can still time out.
- Delayed embedding results no longer remove a newer verified, searchable vector for the same entity. Database schema remains v14.

### v6.4.6 (2026-11-12)

- **Fixed — starting the engine no longer changes an already-initialised database file.** Every boot ran
  `INSERT OR IGNORE INTO embedding_profiles`; on that `AUTOINCREMENT` table the statement added no row but still
  advanced `sqlite_sequence`, so a session that was only opened and closed left a different file. A launcher that
  compares the whole-file hash across two machines then refused the other machine. The profile is now looked up
  first and inserted only when missing. Measured on macOS: a 150 MB database copy keeps the same sha256 across two
  boots with no tool call (`off` and `lazy`), where 6.4.5 changed it on each boot.
- **Fixed — a reused chunk vector is an independent buffer on every Node 24.x.** The copy was made with
  `Buffer.from`, which Node 24.22 places in its shared pool (the pool grew from 8 KiB to 64 KiB), so the copy came
  back at a non-zero `byteOffset` and the test suite failed there. Stored vectors were not affected: the engine
  writes the buffer itself, not its underlying `ArrayBuffer`. Measured on Node 24.12.0 and 24.22.2.
- Releases are now published from GitHub Actions with npm trusted publishing (no token, no 2FA prompt).
- Not measured: Windows.

### v6.4.5 (2026-11-10)

- **Changed — the embedding model is in memory only while it is being used.** `lazy` no longer loads it at boot. The
  first search or write that needs it loads it and waits (about 2 s on a warm disk) and still runs the vector path;
  after `RAG_MEMORY_MODEL_IDLE_MS` (default 180000, `0` = keep resident) without use it leaves memory. Measured on
  macOS: an idle engine holds about 0.55 GB instead of about 2 GB, with the same top-10 order on 143 frozen queries.
  `model_state` now normally reads `idle`.
- **Changed — when search answers from FTS5 only.** A model that is merely out of memory no longer causes it. It now
  happens when the model files are not on the machine yet, when loading really failed or a caller has waited 45 s, with
  `RAG_MEMORY_EMBEDDINGS=off`, and during a legacy DB's reconciliation. `eager` keeps the model resident.
- Not measured: Windows, a cold disk cache, several engines loading at the same moment.

### v6.4.4 (2026-11-07)

- **Fixed — the similarity numbers are real cosine similarities.** The vec0 tables use the default L2 metric and the
  embeddings are unit-normalized, so cosine similarity = 1 − d²/2. The engine used 1 − d/2 (L2 read as a cosine
  distance): `searchNodes` `similarity` and the default `hybridSearch` `vector_similarity` were too low above cos 0.5
  (cos 0.8 showed ≈0.684) and too high below it (orthogonal vectors showed ≈0.293 instead of 0). Ranking of the default
  search is unchanged (rank fusion uses ranks only).
- **Unchanged on purpose — the legacy paths keep the 6.3.2 score.** `hybridSearch` with `useGraph: true` or with
  summaries on, and the graph-seed threshold (`> 0.4`, about cosine 0.28), stay byte-identical to 6.3.2 for evaluation
  comparability; that score is named `legacyL2AsCosineScore` and is not a cosine.
- **Fixed — chunk vectors without metadata are cleaned up.** Reconciliation now deletes searchable chunk vectors that
  have no `chunk_metadata` row (same rule and batching as entity orphans; off mode only classifies it as deferred).
  `importGraph` no longer creates them: a full replace (`merge: false`) and a same-id document replace delete that
  document's chunk vectors first. Rowids past 2^53 are kept exact.
- **Added — `getKnowledgeGraphStats().server.coverage.{chunk,entity}.orphan_vectors`**: searchable vectors with no
  metadata row (`null` when the slot map cannot be resolved). `missing` keeps its meaning.
- Not measured: Windows, Drive-synced DBs under two machines.

### v6.4.3 (2026-11-02)

- **Fixed — re-embedding no longer leaks vector slots.** sqlite-vec puts a new row only into a free slot of the latest
  1,024-slot chunk, so the old DELETE + INSERT of the same rowid left a hole whenever the row sat in an older chunk (one
  project DB reached 84 chunks for 5,578 vectors, 93.5% empty, 337 of 439 MB). Same-rowid re-embeds (document chunks,
  KG chunks, bulk `embedChunks`, entities) now rewrite the vector in place; entity re-embeds keep their rowid.
- **Added — idle verified rebuild of the vector tables.** When the engine is idle (no tool call, backfill or
  reconciliation; 60 s quiet; checked at most every 10 min) and a table has at least 8 reclaimable chunks that outweigh
  its live vectors, or holds damaged slots, it is rebuilt in one transaction keeping every searchable rowid and its
  exact vector bytes (verified before commit; rolled back otherwise). Skipped at once if another connection holds the
  write lock. Automatic only up to 20,000 live vectors per table (measured on one Mac: 5,600 = 0.44 s, 20,000 =
  1.24 s and +267 MB transient). No VACUUM: the file stops growing; it shrinks only through a VACUUM.
- **Fixed — coverage counts only searchable vectors.** A row whose slot validity bit is 0 (invisible to search) was
  counted as embedded; it is now missing and is repaired: writes and deletes that meet such a slot, or a slot shared by
  two rowids, rebuild the table first in the same transaction, then the backfill re-embeds at the original rowid.
  An unresolvable slot position is reported as an error (`missing: null`), never as a count.
- **Added — `getKnowledgeGraphStats().server.vector_slots`**: per table slots, valid, validity-0, shared, empty,
  reclaimable chunks, whether a rebuild is due and why, and this process's last attempt.
- **Added — write-seq signal** (`[rag-memory] write-seq N` on stderr when the engine's own connection changed rows),
  used by the framework launcher to record a DB handoff only after the engine wrote.
- **Changed — an entity metadata row whose vector row is gone is kept unstamped (missing) instead of deleted**, so the
  backfill re-inserts at the same rowid; new entity rowids are allocated past both tables.
- Not measured: Windows, Drive-synced DBs under two machines, tables above 20,000 vectors.

### v6.4.2 (2026-10-31)

- **Fixed — the engine no longer keeps the peak memory of its largest embedding.** The ONNX session is opened with
  the CPU memory arena off. With it on, one long input (12,000 characters, 5,774 tokens) left the process at about
  8 GB until it exited (1.4 GB after model load), and every MCP client runs its own engine. With it off the same
  input left 1.5-2.4 GB in a probe and 2.7-3.2 GB in the full engine (one Mac, one run each). Vectors are
  byte-identical with the arena on and off. The transient peak while a long input is being embedded is not lowered.
- **Changed — `@huggingface/transformers` 4.3.2** (was `^3.5.1`; onnxruntime-node 1.30.0). The model cache layout is
  unchanged and an existing cache loads without a re-download. Vectors differ from 3.x only in the last bits (cosine
  0.9999995 or higher on 5 inputs); the embedding profile is unchanged, so nothing is re-embedded. Measured on one
  Mac: a 30-character query 128 ms -> 33 ms, a 484-token chunk 739 ms -> 639 ms (3.8.1 with the arena on vs 4.3.2
  with it off). Not measured: fixed-query ranking of existing document vectors against new query vectors, Windows.

### v6.4.1 (2026-10-16)

- **Changed — new opt-in manager method `generateRelationEvidenceChunks(items, { formatVersion: 'evidence-v1' })`.**
  `items` is the whole set of relationships that should have a relationship chunk: on success every relationship KG
  chunk is replaced by evidence-backed chunks for that set, built from verified quotes (document chunk codepoint
  ranges) and current active observations; relationships outside the set get no chunk, and entity chunks and
  relationship rows are untouched. Caps: 1–8 evidence entries per item, ≤ 4,000 codepoints per quote, ≤ 8,000
  codepoints of final body — over-cap input rejects the whole call without writes, never truncated. Not exposed over
  MCP and does not change search defaults. The no-argument generator `generateKnowledgeGraphChunks()` keeps the
  previous entity/triplet bodies, IDs, metadata and counts (the lifecycle and atomicity fixes below still apply);
  calling it replaces existing evidence relationship chunks with triplet chunks. "Evidence-backed" means
  caller-selected evidence whose references the engine verified exist verbatim, not an independent proof.
- **Changed — stale KG chunks leave search immediately.** Deleting a relationship, or changing or removing a cited
  observation or document, removes the KG chunk (vector, FTS row) in the same transaction. No automatic evidence
  regeneration is scheduled; the chunk stays absent until the caller explicitly generates again. A confidence-only
  update refreshes the copied metadata without re-embedding.
- **Changed — `getDetailedContext` resolves KG chunks.** Entity chunks return the entity and its active observations;
  relationship chunks return the relationship plus `evidence_status` (`claim_only` / `refs_available` /
  `refs_unavailable`) and per-reference `available` / `missing` / `mismatch`, with `document_id: null` and
  `document_title: null` in this branch only. Document detail and all `hybridSearch` fields are unchanged, except that
  `full_context_available` is now `false` for a KG chunk whose entity or relationship row is gone.
- **Changed — a failed KG replacement leaves the previous snapshot intact; no partial replacement is published. A KG
  embedding computed for an input that changed meanwhile (text, evidence fingerprint or profile) is dropped,** on the
  dedicated path and in background backfill. A profile change before inference starts embeds under the new profile.
  An evidence row whose reference list is empty or malformed is never written back.
- **Changed — `importGraph` requires string ids for documents and observation sources.** A `documents[i].id` or an
  `observation_sources[i].observation_id` that is not a string (a number, `null`, or missing) rejects the whole import
  before anything is written. Previously such a value was bound as-is: a number such as `7.5` could replace the
  document whose TEXT id is `'7.5'` while the evidence chunks citing it stayed in search.
- **Fixed — `deleteEntities` refreshes cached coverage** after at least one entity was deleted, so the coverage figures
  and `search_mode` reported by `hybridSearch` and stats reflect the deletion without waiting for another write.
- **Changed — oversize blocks split faster.** An oversize block that reaches the fallback split is split using a
  verified token-window estimate, with the previous linear scan kept when no candidate verifies (C6 numbers: framework
  receipts `raw/measurements/2026-10-16-kg-relation-evidence/C6-BENCH.md`, one synthetic input per size on one Mac,
  Node 24.12.0 — not a guarantee for every input). Inputs that never reach this fallback keep their previous
  boundaries. The chunking signature now says `fallback=cp-window-N`; documents stamped `cp-exact-N` stay current
  format. A signature change alone does not re-chunk an unchanged document that still has chunk metadata (missing
  vectors are re-queued without re-chunking; if no chunks remain, the normal path runs).
- **Documented — `limit` sets both the maximum result count and the retrieval depth** (each query variant requests up
  to `limit × 3` vector and up to `limit × 3` FTS candidates, then merged), so results for different limits can
  differ. No algorithm change.

### v6.4.0 (2026-10-03)

- (Published first as `6.4.0-rc.1` on the `next` dist-tag; promoted to `latest` after a canary of the published
  artifact against a backup copy of a real project database: version and model as expected, `hybrid` mode on all
  probes, the identifier probe's answer at rank 4 and the known-item probe's at rank 1, every score <= 2/61,
  query-cold median 445 ms, `query_prefix_version` 2, entity/relation/document/chunk counts unchanged, no errors.)

- **Changed** `hybridSearch` default ranking = reciprocal rank fusion of the vector and FTS5 candidate lists
  (k=60). A chunk that only FTS5 finds — typically an exact identifier, filename or setting key — can now reach
  the top; before, it scored at most 0.0164 and sat under every vector candidate in the measured corpora.
  `relevance_score` on the default call is a rank score (at most 2/61, comparable only within one call). Measured on frozen snapshots: exact-identifier hit@10 7/20 → 18/20; worse on 0 of
  203 queries across three corpora.
- **Changed** the per-result summary path is opt-in (`RAG_MEMORY_SEARCH_SUMMARIES=on`). It embedded every
  sentence fragment of every candidate (median 121 s per search) and its context boost pushed vector-0 chunks
  to rank 1. `off` keeps working. Legacy paths (`summaries=on`, `useGraph: true`) keep the 6.3.2 formula.
- **Changed** with the default model (bge-m3) queries are embedded as raw text: the bge-v1.5 instruction the loader
  prepended to every query is gone (bge-m3 needs none; stored vectors never had it). A custom `EMBEDDING_MODEL` keeps
  the previous query instruction. Paraphrase hit@10 7 → 9 of 20, identifier hit@1 7 → 8,
  document known-item (`hybridSearch`) unchanged or +1; entity known-item (`searchNodes`) hit@10 unchanged,
  hit@1 -1 / -1 / +1 (hub / uap / hal). No re-index.
- Details and rollout: `docs/UPDATING.md`, `specs/changes/search-fusion-rrf/proposal.md`.

### v6.3.2 (2026-09-25)

- **Changed — on macOS the engine takes `-wal` and `-shm` out of cloud sync.** It sets
  `com.apple.fileprovider.ignore#P = 1` on both files after every open (SQLite recreates them after the
  last connection closes, so once is not enough). Measured with Google Drive for desktop: the client
  treated `-wal` as a synced item and put a new file at the path while the engine held the old one open
  (`lsof -p` showed the descriptor inside `FileProvider/…/wharf/delete/`); from then on every write
  failed with `SQLITE_IOERR` ("disk I/O error") until the engine restarted — 10 s to 3 min after start,
  with one engine attached. With the attribute set, the same live database kept the same `-wal` for
  25 min of use. The main database file still syncs. Other platforms: no-op.
- **Changed — a swapped sidecar is detected and the connection reopened.** The idle tick compares the
  `-wal`/`-shm` inodes with the ones recorded at open (two consecutive mismatches) and reopens with the
  same configuration; an `SQLITE_IOERR*` from a checkpoint or a tool call reopens too. A tool that hit
  the I/O error is retried once only if repeating it changes nothing (reads, `createEntities`,
  `createRelations`, `addObservations`, `deleteEntities`, `deleteRelations`); other tools get the
  error back after the reopen. A reopen waits for running tool calls, is not done while shutting
  down, and is braked after 3 in 10 s. A failed reopen retries with backoff and, after 10 failures,
  shuts the server down so the host shows it as failed. A reconciliation cut by a reopen reruns.
- Known limit: writes acknowledged in the last ~1 s before a swap can be lost if the old file is no
  longer readable (the engine tries one checkpoint on the old handle first and logs `walsz-before=`).
- The 6.3.1 `wal_checkpoint(TRUNCATE)` is unchanged. `RESTART` (± `journal_size_limit`) was measured and
  rejected: after SIGKILL its WAL replayed onto a foreign main file 3/3 times.
- No tool, argument, return shape or schema changed. Spec: `specs/changes/wal-sidecar-guard/`.

### v6.3.1

- **Changed — the engine empties the WAL while it is idle.** It runs `wal_checkpoint(TRUNCATE)` itself:
  on a 1 s tick whenever the `-wal` file has bytes in it, ~200 ms after a tool call, first thing in the
  signal handler, and before closing. SQLite folds the WAL only when the *last* connection closes and
  only if that close gets to run; with several engines on one file, or a host that kills the engine
  (measured: codex-cli 0.155.1 sends SIGTERM and SIGKILLs ~185 ms later; Windows terminates children
  outright), frames stayed in the WAL — on 6.3.0 a fresh database sat at 4 KB main + 663 KB WAL for as
  long as the engine ran. In a cloud-synced folder such a WAL can be replayed onto a main file written
  by another machine. A write made in the last ~1 s before a hard kill can still be in the WAL; a 0-byte
  `-wal` and a `-shm` left behind by a hard kill are harmless. Running engines on two machines against
  the same synced file at the same time is still unsafe.
- **Changed — SIGHUP and SIGBREAK shut the engine down cleanly.** Closing the terminal or multiplexer
  pane used to kill the process by default signal action, before the database was closed.
- No tool, argument, return shape or schema changed.

### v6.3.0 (2026-09-16)

- **Changed — a relative `DB_FILE_PATH` now resolves against the server's working directory.** It used
  to resolve against the package install directory, which under `npx` is the npm cache: a relative
  value opened a database in a place nobody looks, with no error. Absolute paths and the unset default
  are unchanged. (Framework spec 2026-09-14 §11-1.) If you relied on the old install-directory
  resolution of a relative path, set an absolute path.
- **Changed — SQLite `mmap_size` is opt-in, default 0.** Measured 2026-09-15 on a Google Drive folder
  (Windows, WAL): with mmap 256 MB, one writer + two readers produced 373,684 `database disk image is
  malformed` reads in 20 s; with mmap 0, none. `RAG_MEMORY_MMAP_SIZE=<bytes>` restores it; the boot
  banner reports the applied value. (Spec §11-2.)

### v6.1.0

**Versioning note.** This content was tagged `v6.0.2` locally before release, but npm never received
a 6.0.2 — it published as **6.1.0**. Coming from any 6.0.x, upgrading to 6.1.0 brings exactly this
fix.

- **Fixed — a failure mid-deletion could leave partial state.** Deleting an entity ran its cleanup
  steps (embeddings → chunk associations → relationships → the entity row) with no wrapping
  transaction, so a failure in the middle committed the earlier steps: embeddings and links purged
  while the entity itself survived. Each entity's deletion is now one transaction — any step fails,
  that entity's whole sequence rolls back. Batch semantics are unchanged: other entities still
  proceed when one fails.
- **Fixed — deleting an entity left its knowledge-graph chunks behind.** Two gaps compounded: the
  delete path never invoked the entity-chunk sweeper, and KG relationship chunks are keyed by
  `relationship_id`, so once the relationship rows were deleted their ids could no longer be found
  and those chunks dangled forever — still vector-searchable after both of their endpoints were
  gone. Deletion now captures relationship ids *before* removing the rows and sweeps both: stale
  entity chunks via the existing `deleteStaleKgChunks`, captured relationship chunks via the new
  `deleteKgRelationshipChunks` projection helper. Practical exposure today is bounded — the chunk
  generation path is dormant (not tool-exposed) — but once seeded these chunks stay retrievable
  unless swept here.
- Regression: `test/delete-entities-kg-hygiene.test.mjs` (registered in `verify:engine`) covers both,
  verified RED before the fix; a mutation check confirms that removing the transaction reproduces the
  partial state (`entities_alive=1` with `relationships_left=0`). Full suite green (`npm test`,
  46-call chain).

### v6.0.1

**Versioning note.** Both changes below stop links from being created that should never have been
created, and restore links that should have been. No tool signature, return shape or schema
changes, so this is a patch: **derived-link density is not part of the compatibility contract**.
Read the entries as "linking got more precise", not as an API break.

- **An observation alias must now also appear in the entity's own name.** 6.0.0 capped how many
  entities may share a token. That answers "does this token point at one entity?" and says nothing
  about the other direction, so an entity that mentions a common filename *once* still attached to
  every chunk containing it — and, being the sole owner, sailed through the cap. The cap stopped
  the explosion, not the magnet. Measured after the 6.0.0 cleanup on a live corpus: 2,014
  alias-only links remained and **34 entities held 68.1%** of them; the largest had the entity name
  in **zero** of its chunks. Requiring the token (or its stem) to appear in the name brings that to
  6 entities / 42.1%, and what remains are entities that really are about that file. Expect far
  fewer alias links on new ingests; existing rows are not rewritten.
- **A chunk-frequency cap was measured and rejected on the evidence, not on cost.** The full-corpus
  scan is 585ms (731 tokens x 2,913 chunks). It was rejected because the sweep has no knee and every
  cut also removed legitimate links — `log_coverage.py` occurs in 64 chunks and belongs to an entity
  about exactly that file. The name condition is structural: no threshold, same meaning at any
  corpus size.
- **Fixed — entity names whose own edge is punctuation never linked.** The Latin matcher used
  `\b<name>\b`. `\b` asserts a transition between a word character and a non-word character, so when
  the name itself starts or ends with punctuation — `Widget Review (2026-05-27)`, `--build-flag` —
  there is no transition to assert and the pattern cannot match however the text reads. Measured on
  a live 2,913-chunk / 312-name corpus: **23 standalone occurrences across 13 names** were invisible.
  Both the chunk matcher and the document range finder now accept an occurrence whose neighbours on
  both sides are non-word. **Not a widening**: both sides must still be non-word, so `Data` continues
  not to match inside `Database`. The scan runs on the original text rather than a lowercased copy,
  because folding can change length (`İ` becomes two units) and the range finder converts these
  indices to codepoints.
- Regressions: `test/alias-link-gate.test.mjs` (magnet case) and `test/entity-name-boundary.test.mjs`,
  both registered in `verify:engine` and both verified to fail without their fix.

### v6.0.0

- **Breaking — observation-derived alias links are now gated.** `autoLinkEntities` used to take every
  `stem.ext` token appearing anywhere in an entity's observations and link that entity to every chunk
  containing the token as a substring. Measured on a live 2,891-chunk / 604-entity corpus: 65,388 of
  66,841 `chunk_entities` rows (97.8%) existed only because of such a hit, and one token — `agents.md`,
  held by 88 entities — accounted for 39,248 of the 80,096 distinct (chunk, entity) pairs any alias
  could reach (49.0%). The regex also accepted things that are not filenames at all (`v3.3`,
  `gpt-5.6`, `1.7mb`, `github.com`, `os.path`).
  A token now has to (a) look like a filename — extension whitelist, stem ≥ 3 chars, non-numeric
  stem — and (b) be held by at most 3 entities, and it must match on token boundaries so `foo.py` no
  longer matches inside `notfoo.pyc`. Effect on the same corpus: alias links 100% → 4.0%. Filtering by
  extension alone leaves 92.3%, so the owner cap is what does the work. The cap is a judgement, not a
  discovered boundary — the sweep is smooth (`owners<=1` 1.6% … `<=10` 19.9%) — and it is a cap, not a
  ban: a filename named by one to three records still links, which is what the alias path was for.
- **What this means for existing databases.** Nothing is rewritten on upgrade: rows already in
  `chunk_entities` stay, and new ingests simply link far less. Links have always been a function of
  when a document was last processed (nothing re-links older documents when entities are added), and
  `chunk_entities` has no provenance column, so old alias rows cannot be told apart from name matches
  after the fact. If you want the old noise gone you have to clean it offline, before or after
  upgrading. Callers that assumed dense `chunk_entities` coverage will see sparser graphs.
- Regression: `test/alias-link-gate.test.mjs` (registered in `verify:engine`), verified to fail
  without the gate.

### v5.3.0
- (Published first as `5.3.0-rc.1` on the `next` dist-tag; promoted to `latest` after a canary run of the published artifact against a real project database: default call carries no `graph_boost` and equals explicit `useGraph:false`, the known-item probe from the 2026-08-17 measurement returns the correct gotcha at rank 1, opt-in `true` still exposes `graph_boost`, schema/MCP defaults read `false`.)
- **Behavior change — `hybridSearch` graph re-ranking is now opt-in** (`useGraph` default `true` → `false`; tool schema, MCP exposure and the manager signature agree). Omitting the argument now means "no graph re-ranking" — a behavior change for callers that relied on the old default, hence a release-candidate first (`next` dist-tag, fleet canary) before stable. Measured 2026-08-17 on three real corpora (self-retrieval, usable samples 120/117/120, summaries off): with the additive graph boost on, the known-item chunk got worse in 46/49/52 samples and better in 3/2/0 (sign test p < 7e-11 per corpus), 106 targets left the top-10 entirely; reproduced on the summaries-on product path (HAL, 20 paired samples: hit@1 10→7, hit@5 18→13). Mechanism: only query-matched/connected entities score, but the per-entity boost saturates the cap quickly, so heavily-linked chunks can outrank the exact chunk even at `vector_similarity` 0. This is a harm-reduced default, not a validated graph improvement: the boost path is unchanged for `useGraph: true` (legacy/experimental re-ranker for back-compat and evaluation; the graph does not generate candidates — for relationship exploration use `openNodes` → `getNeighbors`). Regression lock: `test/search-graph-default.test.mjs`.
- (v5.0.0–v5.2.0 notes live in the git tags / `docs/UPDATING.md`.)

### v4.0.0

**Observation lifecycle (schema v13).** Observations used to be a JSON array of strings on the
entity row. A correction overwrote a string, so the fact that it *was* a correction disappeared —
and if you deleted the wrong duplicate, nothing recorded that either. Observations now have stable
ids, provenance, and a status, and `entities.observations` becomes a projection synthesised from
the `active` revisions.

- **Corrections keep the previous revision.** `correctObservation({observation_id, content, change_kind, reason})`
  (since v6.5.0 also `old_text`)
  marks the old revision `superseded` and inserts a new one that inherits its position in the array,
  so a correction does not reorder anything.
- **Search returns `active` revisions only.** A retracted or superseded fact stops coming back from
  `openNodes` / `searchNodes` / `readGraph` / `getNeighbors` without being destroyed.
- **`getObservationHistory({entity_name | observation_id | root_id})` is the only history surface.**
  It always returns `{ roots: [...] }`, one root per logical observation, revisions oldest-first.
  Optional `status`, `contains` and `limit` return only the matching revisions plus `matched_roots`,
  e.g. to find the one `observation_id` to correct on an entity with hundreds of observations.
- **State transitions are a table, not a guess**: `retract` / `restore` / `approve` / `decline`.
  `superseded` is terminal. Anything outside the table is rejected.
- **Provenance**: `addObservations` and `createEntities` accept `sources: [{source_kind, source_ref, source_hash?}]`.
  Repeated content from a *new* source adds evidence to the existing revision instead of a duplicate.
  Unknown provenance is zero source rows — the engine does not invent one.
- **`observation_ids`**: `addObservations` and `createEntities` return ids aligned 1:1 with the input,
  `null` where no revision was created (dedup or source-only).
- **`purgeObservation({observation_id, confirm: 'PURGE'})`** (since v6.5.0 also `old_text`) physically deletes, as a suffix purge from the
  target to the newest revision of that root. It is separate, explicit, and almost never what you want.
- **⚠️ BREAKING**: `deleteObservations` is deprecated. It now performs a soft **retract** instead of
  a delete, and a batch where any item matches two or more active revisions **aborts with zero
  mutations** — v3.6 deleted every duplicate and carried on, but a machine cannot tell which
  revision was meant. Use `retractObservation` to say which one.
- Migration to v13 writes a recovery point first (`<db>.v12.bak`) using the SQLite Online Backup API,
  and verifies it — `quick_check` plus FTS5's own `integrity-check`, because a snapshot can be
  structurally valid and still have a broken full-text index. **An existing one is never
  overwritten**: the next attempt writes `.bak.1`, then `.bak.2`. Every file in that rotation was
  taken before any schema change, so each is a valid pre-migration snapshot on its own and nothing
  has to prove which matches the live database. Slots are bounded and a full set refuses to migrate.
  Conversion runs in one transaction with two gates: `PRAGMA foreign_key_check`, then a byte-exact
  comparison of the rebuilt projection against the original array. `foreign_keys` is checked at boot
  and the server refuses to migrate without it. Restore and slot-exhaustion runbook:
  `docs/UPDATING.md`.

### v3.6.0
- **Lite install / lazy boot**: the MCP server connects immediately — FTS5 search, knowledge graph and CRUD work from the first second, while the bge-m3 model (~1.2GB) loads or downloads in the background. Hybrid search switches on automatically. Requires Node **>= 24**.
- **Version-independent model cache** with a cross-process download lock: engine version bumps no longer re-download the model, and concurrent servers on one machine never corrupt a download. Cleaning the npx cache no longer deletes the model.
- **Embedding provenance + automatic backfill**: every vector records its input hash and model profile; anything missing or stale (including rows written while the model was unavailable) is re-embedded automatically with a per-target retry cap. Fixes a long-standing defect where `deleteObservations` left stale entity vectors behind.
- **Search state transparency**: responses report `search_mode` (`hybrid` / `hybrid-partial` / `fts-only`), model state, provenance coverage and a `degradation_reason`; `searchNodes` gains a lexical FTS fallback so entities never disappear from search while embeddings catch up. `getKnowledgeGraphStats` gains a `server` block (version, node, states, coverage) for update-reliability checks.
- **⚠️ BREAKING**: (1) `hybridSearch` now returns an envelope `{results, search_mode, model_state, coverage, degradation_reason?}` instead of a bare array (per-item `search_mode` removed). (2) `deleteObservations` returns `{results: [{entityName, deleted, embedding_status}], total_deleted}` instead of a success string. Error responses now set `isError: true`. Migration/rollback and fleet-rollout guidance: `docs/UPDATING.md`.

### v3.5.0
- **Atomic `syncDocumentFromFile`**: embeddings are computed before any DB write, then applied in a single synchronous transaction, so a failed embedding (e.g. model still loading) leaves the existing document fully intact instead of a half-deleted or partially-embedded state.
- **`content_hash` dedup**: unchanged files short-circuit the delete/chunk/embed pipeline (`skipped: true`), with a completeness gate that still re-processes a partially-embedded document.
- **FTS5-only graceful degradation**: when the embedding model is unavailable, `hybridSearch` returns BM25 (full-text) results tagged `search_mode: 'fts-only'` instead of failing the whole query.

### v3.4.0
- **`syncDocumentFromFile`: one-call server-side document sync** - reads a file on the server and runs the full pipeline (`deleteDocuments` → `storeDocument` → `chunkDocument` → `embedChunks` → `linkEntitiesToDocument`) in a single call, returning only a terse summary `{ documentId, bytes, chunks, embeddedChunks, linkedEntities, warning? }`. File content is read server-side and never routed through the model context, collapsing the usual 5 tool calls per document into one and keeping conversation context flat (the dominant cost of large sync runs). 30 → 31 tools.

### v3.3.6
- **Publish-time invariant test** — `npm run verify:invariants` (wired as `prepublishOnly`) catches `chunkText` offset regressions before they ship. Tests ASCII / Korean / emoji-heavy / mixed CJK + supplementary plane / pure supplementary inputs against the codepoint-slice contract.
- **`chunkText` extracted to `src/chunkText.ts`** — algorithm now testable in isolation. The class method is a thin wrapper. No user-facing API change.
- **README accuracy** — tool count corrected to 30, migration count to 11, Graph Analytics tools surfaced.

### v3.3.5
- **Fix: chunk offsets stored as JS UTF-16 units instead of Unicode codepoints** — Korean/CJK/emoji documents had `start_pos`/`end_pos` that disagreed with SQL `substr` and Python slicing for any chunk crossing a supplementary character. `chunkText` now maintains parallel UTF-16 + codepoint cursors and reports codepoint offsets.
- **Migration v11** — converts existing `chunk_metadata.start_pos`/`end_pos` from UTF-16 units to codepoints by re-locating each chunk via `indexOf` and counting codepoints.

### v3.3.4
- **Migration version 9 → 10 jump + `ALTER TABLE` idempotency guards** — some databases from early v3.x experiments (Ollama dimension swap) had recorded a migration at version 9, causing the new v9 migration to silently no-op. Bumped to version 10 and added `PRAGMA table_info` guards so the column-add is safe to re-run.

### v3.3.3
- **Separate token-space and char-space offsets in `chunk_metadata`** — added `start_token`/`end_token` columns. Existing `start_pos`/`end_pos` are reinterpreted as character offsets into `documents.content`. Backfill migration recomputes char offsets via `indexOf` with a per-document cursor; misses leave NULL so callers can re-chunk to repair.

### v3.3.0
- **Graph analytics (graphology)** — three new MCP tools: `getGraphMetrics` (degree / betweenness / closeness / pagerank), `detectCommunities` (Louvain + modularity), `analyzeGraphStructure` (density / components / clustering). 27 → 30 tools.

### v3.2.1
- **Fix: `autoLinkEntities` silent failure** — was JOINing a non-existent `observations` table (observations are stored as JSON array column in `entities`). Changed to direct column select + `JSON.parse()`.

### v3.2.0
- **Chunk-level entity linking in `linkEntitiesToDocument`** — entities are now linked only to chunks where they actually appear (using `buildEntityMatcher` word-boundary/CJK matching), instead of blanket-linking to all chunks. Fixes search result domination by heavily-linked documents.
- **Graph boost decay + hard cap** — per-entity scores are sorted descending and decayed geometrically (0.5^i): 1st entity 100%, 2nd 50%, 3rd 25%, etc. Hard cap at 0.4 prevents graph signal from overwhelming vector similarity.

### v3.0.0
- **Back to self-contained embeddings** — reverted from Ollama dependency (v2.x) to built-in `@huggingface/transformers` with bge-m3 (1024-dim). No external services required.
- **Cross-lingual search** — auto-detects non-English queries and performs dual-language search
- **External dictionary** — optional `.memory/dictionary.json` for custom translation pairs
- **Modular tool system** — tools extracted into `src/tools/` with structured registry
- **Migration system** — extracted into `src/migrations/` with versioned schema upgrades
- **Dynamic version reporting** — MCP server version now reads from package.json
- **MIT LICENSE file** — included in published package

### v1.9.0
- **Multi-hop graph traversal** — `getNeighbors` tool with `WITH RECURSIVE` CTE, depth 1-5, cycle detection, bidirectional
- **Embedding LRU cache** — 500-entry in-memory cache, skips redundant re-computation
- **Configurable model** — `EMBEDDING_MODEL` env var to use alternative embedding models
- 27 tools total at this version (30 as of v3.3.0+)

### v1.8.0
- **MCP SDK 1.27.1** — protocol 2025-11-25, security fix GHSA-345p-7cg4-v4c7 (CVSS 7.1)
- **Tool Annotations** — all tools annotated (readOnlyHint, destructiveHint, idempotentHint)
- **SIGTERM graceful shutdown** — clean exit without ONNX mutex crash

### v1.7.0
- **SQLite optimization** — WAL mode, 32MB cache, 256MB mmap, busy_timeout
- **FTS5 full-text search** — BM25 keyword matching + Reciprocal Rank Fusion with vector search
- **updateRelations** — update confidence scores and metadata without delete+recreate
- **exportGraph / importGraph** — JSON backup and restore (merge or replace)
- **Batch embedding** — `embedAllEntities` processes 32 entities in parallel
- **Temporal filtering** — `searchNodes` with `since`/`until` ISO 8601 date filters
- **better-sqlite3 12.x** — SQLite 3.51.3 with query planner improvements
- **sqlite-vec 0.1.7** — DELETE space reclaim, KNN distance constraints
- **DB indexes** — entityType, relationType, chunk lookups
- **SQL safety** — `safeRowid()` validation for vec0 operations

### v1.6.0
- **Entity upsert** — merges new observations into existing entities instead of ignoring duplicates
- **Observation timestamps** — auto `[YYYY-MM-DD]` prefix for staleness tracking
- **Dedup by content** — date-stripped comparison prevents duplicate observations

### v1.5.0
- **Chunk-level entity linking** — precision linking to specific chunks, not all chunks
- **Word boundary + CJK matching** — Latin word boundaries, CJK substring matching
- **Observation-derived aliases** — file paths from observations matched against chunks

### v1.4.x
- Switched to **bge-m3** (1024-dim, 100+ languages)
- fp16 quantization, instruction prefix optimization

## Development

```bash
git clone https://github.com/bripin123/rag-memory-epf-mcp.git
cd rag-memory-epf-mcp
npm install
npm run build
npm test                  # build + invariant verification
npm run verify:invariants # standalone invariant test (assumes dist/ built)
```

`npm publish` automatically runs `prepublishOnly` (`build` + `verify:invariants`); a chunk-offset regression blocks the publish at the source.

## License

MIT License. See [LICENSE](LICENSE).

### Third-Party Model Licenses

| Component | License | Details |
|-----------|---------|---------|
| **bge-m3** | MIT | [Model card](https://huggingface.co/BAAI/bge-m3) |
| **@huggingface/transformers** | Apache 2.0 | JS inference runtime |

Model weights are downloaded at runtime and not bundled in this package.

---

**Built with**: TypeScript, SQLite (WAL + FTS5 + sqlite-vec), bge-m3, MCP SDK 1.27.1
