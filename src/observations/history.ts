import type Database from 'better-sqlite3';

// A derived id is only a candidate. Check both UNIQUE keys, including external import ids.
// Reject unpaired surrogates before binding: UTF-8 conversion silently replaces them with U+FFFD.
export function assertIdentityText(value: string, field: string): void {
  if (typeof value !== 'string' || /[\uD800-\uDFFF]/u.test(value)) throw new Error(`invalid_${field}`);
}

export function entityIdForName(name: string): string {
  assertIdentityText(name, 'entity_name');
  return `entity_${name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '_')}`;
}

export function assertEntityIdentity(db: Database.Database, id: string, name: string): void {
  if (db.prepare(`SELECT 1 FROM entities WHERE (id = ? AND name IS NOT ?) OR (name = ? AND id IS NOT ?)`)
        .get(id, name, name, id)) throw new Error(`entity_name_collision: requested ${JSON.stringify(name)}`);
}

// Use an imported string id only when the unique name matches exactly and the
// derived key is free. The lookup and its caller share a transaction.
export function resolveEntityId(db: Database.Database, name: string): string {
  const derived = entityIdForName(name);
  if (!name) throw new Error('invalid_entity_name');
  const row = db.prepare('SELECT id FROM entities WHERE name = ?').get(name) as { id: string } | undefined;
  const id = row ? row.id : derived;
  if (!id || typeof id !== 'string') throw new Error(`invalid_entity_id: requested ${JSON.stringify(name)}`);
  assertEntityIdentity(db, id, name);
  if (id !== derived && db.prepare('SELECT 1 FROM entities WHERE id = ?').get(derived)) {
    throw new Error(`entity_name_collision: requested ${JSON.stringify(name)}`);
  }
  return id;
}

// spec §6.2: history 의 유일한 창구.
// 응답은 항상 roots 배열이다 (entity_name 이면 N개, root_id/observation_id 면 1개).
// 단일 객체로 두면 entity_name 선택자와 cardinality 가 모순된다.
export const OBSERVATION_STATUSES = ['active', 'provisional', 'superseded', 'retracted'] as const;

export interface HistorySelection {
  entity_name?: string; observation_id?: string; root_id?: string;
  status?: typeof OBSERVATION_STATUSES[number]; contains?: string; limit?: number;
}

export function getObservationHistory(db: Database.Database, sel: HistorySelection):
  { roots: any[]; matched_roots?: number } {
  // Read identity and revisions from the same snapshot, even for direct callers.
  return db.transaction(() => readHistory(db, sel))();
}

function readHistory(db: Database.Database, sel: HistorySelection): { roots: any[]; matched_roots?: number } {
  // 정확히 하나만 받는다. 우선순위를 조용히 적용하면 두 개를 넘긴 호출자가
  // *다른* 선택자의 답을 받고 그 사실을 모른다 — 실측으로 entity_name 이 유효한데
  // 존재하지 않는 root_id 가 이겨서 `{roots: []}` 가 나갔다(advisor beta 발견 4-2).
  const given = (['entity_name', 'observation_id', 'root_id'] as const)
    .filter(k => sel[k] !== undefined && sel[k] !== null && sel[k] !== '');
  if (given.length === 0) {
    throw new Error('getObservationHistory requires one of: entity_name, observation_id, root_id');
  }
  if (given.length > 1) {
    throw new Error(
      `getObservationHistory takes exactly one selector, got ${given.length} (${given.join(', ')}). ` +
      `Applying a precedence order would silently answer a different question than the one asked.`);
  }

  if (sel.status !== undefined && !OBSERVATION_STATUSES.includes(sel.status)) {
    throw new Error(`status must be one of: ${OBSERVATION_STATUSES.join(', ')}`);
  }
  if (sel.contains === '') throw new Error('contains must not be empty');
  if (sel.limit !== undefined && !(Number.isInteger(sel.limit) && sel.limit > 0)) {
    throw new Error('limit must be a positive integer');
  }
  const filtered = sel.status !== undefined || sel.contains !== undefined || sel.limit !== undefined;

  let rootIds: string[];
  if (sel.root_id) {
    rootIds = [sel.root_id];
  } else if (sel.observation_id) {
    const r = db.prepare(`SELECT root_id FROM entity_observations WHERE observation_id = ?`)
      .get(sel.observation_id) as { root_id: string } | undefined;
    rootIds = r ? [r.root_id] : [];
  } else if (sel.entity_name) {
    const entityId = resolveEntityId(db, sel.entity_name);
    rootIds = (db.prepare(`SELECT root_id FROM observation_roots
                           WHERE entity_id = ? ORDER BY projection_order`)
      .all(entityId) as Array<{ root_id: string }>).map(r => r.root_id);
  } else {
    throw new Error('getObservationHistory requires one of: entity_name, observation_id, root_id');
  }

  // 고르는 조건이 있으면 맞는 판본만 낸다. 관찰이 수백 개인 entity 에서 고칠 판본의 번호 하나를 얻으려고
  // 이력 전체를 받지 않게 한다(그 응답이 커서 호출자들이 DB 를 직접 열었다).
  let keep: Set<string> | undefined;
  let matchedRoots = 0;
  if (filtered) {
    // 「최근」 = 실제 시각. 시각 표기(시간대)가 섞일 수 있어 글자로 비교하지 않는다. 같은 시각이면 내보내기·가져오기에도
    // 그대로인 자리 번호로 정한다(rowid 는 가져올 때 새로 매겨진다).
    const byRoot = db.prepare(`SELECT o.observation_id, r.projection_order AS place, o.revision_no AS rev,
        COALESCE(julianday(o.recorded_at), 0) AS at
      FROM entity_observations o JOIN observation_roots r ON r.root_id = o.root_id
      WHERE o.root_id = ? AND (? IS NULL OR o.status = ?) AND (? IS NULL OR instr(o.content, ?) > 0)
      ORDER BY at, rev`);
    const status = sel.status ?? null, contains = sel.contains ?? null;
    const matches = rootIds.map(rid => ({ rid,
      revs: byRoot.all(rid, status, status, contains, contains) as Array<{ observation_id: string; place: number; rev: number; at: number }>,
    })).filter(m => m.revs.length > 0);
    matchedRoots = matches.length;
    if (sel.limit !== undefined) {
      const last = (m: typeof matches[number]) => m.revs[m.revs.length - 1];
      matches.sort((a, b) => last(b).at - last(a).at || last(b).place - last(a).place);
      matches.length = Math.min(matches.length, sel.limit);
    }
    rootIds = matches.map(m => m.rid);
    keep = new Set(matches.flatMap(m => m.revs.map(r => r.observation_id)));
  }

  const roots = rootIds.map(rid => {
    const root = db.prepare(`SELECT * FROM observation_roots WHERE root_id = ?`).get(rid) as any;
    if (!root) return null;
    const revs = db.prepare(
      `SELECT * FROM entity_observations WHERE root_id = ? ORDER BY revision_no`
    ).all(rid) as any[];
    // 정렬 = recorded_at, 동시각이면 event_id 사전순 (결정론)
    const events = db.prepare(
      `SELECT * FROM observation_events WHERE root_id = ? ORDER BY recorded_at, event_id`
    ).all(rid) as any[];
    return {
      root_id: root.root_id,
      entity_id: root.entity_id,
      projection_order: root.projection_order,
      revisions: revs.filter(v => !keep || keep.has(v.observation_id)).map(v => ({
        observation_id: v.observation_id,
        revision_no: v.revision_no,
        content: v.content,
        status: v.status,
        supersedes_id: v.supersedes_id,
        recorded_at: v.recorded_at,
        superseded_at: v.superseded_at,
        sources: db.prepare(`SELECT source_kind, source_ref, source_hash, recorded_at
                             FROM observation_sources WHERE observation_id = ?
                             ORDER BY recorded_at, source_kind, source_ref`).all(v.observation_id),
        // 이 revision 을 from/to 로 지목한 event 만
        events: events.filter(e => e.from_id === v.observation_id || e.to_id === v.observation_id),
      })),
    };
  }).filter(Boolean) as any[];

  roots.sort((a, b) => a.projection_order - b.projection_order);
  return filtered ? { roots, matched_roots: matchedRoots } : { roots };
}
