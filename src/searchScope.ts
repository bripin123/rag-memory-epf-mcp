import type Database from 'better-sqlite3';
import { z } from 'zod';

const nonblankPattern = /\S/;
const nonblank = z.string().regex(nonblankPattern, 'Expected a nonblank string');
const day = z.string().date();
export const searchScopeSchema = z.object({
  documentIds: z.array(nonblank).min(1).optional(),
  documentIdPrefix: nonblank.optional(),
  types: z.array(nonblank).min(1).optional(),
  createdSince: day.optional(),
  createdUntil: day.optional(),
}).strict().superRefine((scope, ctx) => {
  if (!Object.values(scope).some(v => v !== undefined)) {
    ctx.addIssue({ code: 'custom', message: 'scope requires at least one filter' });
  }
  const { createdSince, createdUntil } = scope;
  if (createdSince && createdUntil && createdSince > createdUntil) {
    ctx.addIssue({ code: 'custom', message: 'createdSince must not exceed createdUntil' });
  }
});
export type SearchScope = z.infer<typeof searchScopeSchema>;

// JSON Schema cannot infer constraints from the refinement callback.
// Share this declaration between tools/list and capability introspection.
const textItem = { type: 'string', pattern: nonblankPattern.source };
export const searchScopeCapability = {
  type: 'object', optional: true, additionalProperties: false, minProperties: 1, required: [],
  description: 'Returns matching document chunks only. Excludes graph chunks. This does not restrict access. ' +
    'Supply at least one filter. Filters intersect. ' +
    'createdSince must not exceed createdUntil. The server reads type and created from leading Markdown frontmatter. ' +
    'Only absent keys fall back to metadata.type and metadata.date. Invalid or duplicate fields count as missing. ' +
    'scope.missing_documents counts documents within ID filters lacking a required field.',
  properties: {
    documentIds: { type: 'array', items: textItem, minItems: 1, description: 'Match any exact document ID.' },
    documentIdPrefix: { ...textItem, description: 'Literal, case-sensitive prefix of the document ID.' },
    types: { type: 'array', items: textItem, minItems: 1, description: 'Match any listed type.' },
    createdSince: { type: 'string', format: 'date', description: 'Earliest creation day, inclusive (YYYY-MM-DD).' },
    createdUntil: { type: 'string', format: 'date', description: 'Latest creation day, inclusive (YYYY-MM-DD).' },
  } satisfies Record<keyof SearchScope, object>,
};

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
    const match = /^(type|created):(?:[ \t]+(.*))?$/.exec(line);
    if (!match) continue;
    const key = match[1] as keyof typeof fields;
    // Preserve presence even for an invalid value. Only absent keys may
    // inherit metadata, and a duplicate must not erase the other field.
    if (key in fields) { fields[key] = undefined; continue; }
    fields[key] = undefined;
    const raw = (match[2] ?? '').trim();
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
  const { ids, missing } = matchingDocuments(db, scope);

  // Inference and optional summaries yield to other writers. Re-read only
  // candidate documents, preserving the initial ID intersection.
  function recheck(candidates: Array<{ source_id?: string }>): Set<string> {
    if (!scope.types && !createdSince && !createdUntil) return ids;
    const documentIds = candidates.flatMap(r => r.source_id && ids.has(r.source_id) ? [r.source_id] : []);
    return matchingDocuments(db, { ...scope, documentIds }).ids;
  }
  return { recheck, empty: ids.size === 0, json: JSON.stringify([...ids]), info: { missing_documents: missing } };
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
      const type = 'type' in head ? head.type : (typeof meta?.type === 'string' ? meta.type.trim() : undefined);
      const date = 'created' in head ? head.created : (typeof meta?.date === 'string' ? meta.date.trim() : undefined);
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
