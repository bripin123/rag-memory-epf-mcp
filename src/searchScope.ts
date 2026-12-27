import type Database from 'better-sqlite3';
import { z } from 'zod';

const nonblank = z.string().regex(/\S/, 'Expected a nonblank string');
const day = z.string().date();
export const searchScopeSchema = z.object({
  documentIds: z.array(nonblank).min(1).optional(),
  documentIdPrefix: nonblank.optional(),
  types: z.array(nonblank).min(1).optional(),
  createdSince: day.optional(),
  createdUntil: day.optional(),
}).strict();
export type SearchScope = z.infer<typeof searchScopeSchema>;

type DocumentRow = { id: string; content: string; metadata: string | null };

// Read only top-level single-line scalars in a closed leading Markdown header.
// Never interpret nested keys, YAML tags or a horizontal rule in the body.
function headerFields(content: string) {
  const start = /^\uFEFF?---[ \t]*\r?\n/.exec(content);
  if (!start) return {};
  const rest = content.slice(start[0].length);
  const end = /^---[ \t]*\r?$/m.exec(rest);
  if (!end) return {};
  const fields: { type?: string; created?: string } = {};
  for (const line of rest.slice(0, end.index).split(/\r?\n/)) {
    const match = /^(type|created):[ \t]+(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1] as keyof typeof fields;
    if (key in fields) return {}; // ambiguous duplicate
    const raw = match[2].trim();
    const quoted = /^(?:"([^"]*)"|'([^']*)')(?:[ \t]+#.*)?$/.exec(raw);
    const plain = raw.replace(/[ \t]#.*$/, '').trim();
    if (quoted) fields[key] = (quoted[1] ?? quoted[2]).trim() || undefined;
    else if (plain && !/^['"\[\]{}|>!&*#]/.test(plain) && !/^(?:null|~)$/i.test(plain)) fields[key] = plain;
  }
  return fields;
}

export function resolveSearchScope(db: Database.Database, input: SearchScope) {
  const scope = searchScopeSchema.parse(input);
  const { createdSince, createdUntil } = scope;
  if (!Object.values(scope).some(v => v !== undefined)) throw new Error('scope requires at least one filter');
  if (createdSince && createdUntil && createdSince > createdUntil) {
    throw new Error('createdSince must not exceed createdUntil');
  }
  const { ids, missing } = matchingDocuments(db, scope);

  // Inference and optional summaries yield to other writers. Re-read only
  // candidate documents, preserving the initial ID intersection.
  function recheck(candidates: Array<{ source_id?: string }>): Set<string> {
    if (!scope.types && !createdSince && !createdUntil) return ids;
    const documentIds = candidates.flatMap(r => r.source_id && ids.has(r.source_id) ? [r.source_id] : []);
    return matchingDocuments(db, { ...scope, documentIds }).ids;
  }
  return { recheck, json: JSON.stringify([...ids]), info: { missing_documents: missing } };
}

function matchingDocuments(db: Database.Database, scope: SearchScope) {
  const { documentIds, documentIdPrefix, types, createdSince, createdUntil } = scope;
  const needsDate = !!(createdSince || createdUntil);
  const needsFields = !!types || needsDate;
  const ids = new Set<string>();
  let missing = 0;
  // Bind one JSON array even for a long ID list. Avoid fetching document bodies
  // for ID-only filters, and count missing fields only inside the ID selection.
  const rows = db.prepare(`
    SELECT id ${needsFields ? ', content, metadata' : ''} FROM documents
    WHERE (@ids IS NULL OR id IN (SELECT value FROM json_each(@ids)))
      AND (@prefix IS NULL OR instr(id, @prefix) = 1)
  `).iterate({ ids: documentIds ? JSON.stringify(documentIds) : null, prefix: documentIdPrefix ?? null });
  for (const row of rows as Iterable<DocumentRow>) {
    if (needsFields) {
      const head = headerFields(row.content);
      let meta;
      try { meta = JSON.parse(row.metadata ?? '{}'); } catch { meta = {}; }
      const type = head.type ?? meta?.type;
      const date = head.created ?? meta?.date;
      if ((types && (typeof type !== 'string' || !type.trim())) ||
          (needsDate && !day.safeParse(date).success)) {
        missing++;
        continue;
      }
      if ((types && !types.includes(type)) || (createdSince && date < createdSince) ||
          (createdUntil && date > createdUntil)) continue;
    }
    ids.add(row.id);
  }
  return { ids, missing };
}
