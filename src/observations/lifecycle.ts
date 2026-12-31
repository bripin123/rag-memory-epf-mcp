import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { stripDatePrefix } from './date-prefix.js';

export type ObsStatus = 'active' | 'superseded' | 'retracted' | 'provisional';
export type ObsEvent = 'add' | 'correct' | 'retract' | 'restore' | 'approve' | 'decline' | 'import';
export type SourceInput = {
  source_kind: 'document' | 'conversation' | 'decision' | 'import';
  source_ref: string;
  source_hash?: string | null;
};

// 순번 정본은 observation_roots 다. entity_observations 로 세면 revision 이
// purge 된 root 의 순번을 재사용해 이후 restore/approve 가 UNIQUE 로 실패한다.
export function nextProjectionOrder(db: Database.Database, entityId: string): number {
  const r = db.prepare(
    `SELECT COALESCE(MAX(projection_order), -1) + 1 AS n FROM observation_roots WHERE entity_id = ?`
  ).get(entityId) as { n: number };
  return r.n;
}

export function recordEvent(db: Database.Database, a: {
  rootId: string; event: ObsEvent;
  fromId?: string | null; toId?: string | null;
  changeKind?: 'correction' | 'world_change' | 'retraction' | null;
  reason?: string | null; actor?: string | null; batchId?: string | null; ts: string;
}): void {
  db.prepare(`INSERT INTO observation_events
    (event_id, root_id, from_id, to_id, event, change_kind, reason, actor, batch_id, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), a.rootId, a.fromId ?? null, a.toId ?? null, a.event,
         a.changeKind ?? null, a.reason ?? null, a.actor ?? null, a.batchId ?? null, a.ts);
}

// 한 관찰에 evidence 를 더한다. 같은 사실이 다른 출처에서 다시 오면
// 새 revision 이 아니라 source link 가 늘어난다(spec §8.3 T13).
export function linkSources(db: Database.Database, observationId: string,
                           sources: SourceInput[], ts: string): number {
  let n = 0;
  for (const s of sources) {
    n += db.prepare(`INSERT OR IGNORE INTO observation_sources
      (observation_id, source_kind, source_ref, source_hash, recorded_at)
      VALUES (?, ?, ?, ?, ?)`)
      .run(observationId, s.source_kind, s.source_ref, s.source_hash ?? null, ts).changes;
  }
  return n;
}

// 새 논리 관찰 = root 1 + rev1 1 + sources N + event 1.
// event 는 기본 'add' 지만 legacy import 경로는 'import' 를 남겨야 한다(spec §6.4):
// 그 관찰은 사람이 방금 추가한 것이 아니라 옛 형식 dump 에서 승격된 것이고,
// 'add' 로 적으면 history 가 유입 경로를 잘못 말한다(advisor beta 발견 1).
export function addRevision(db: Database.Database, a: {
  entityId: string; content: string;
  status: Extract<ObsStatus, 'active' | 'provisional'>;
  sources?: SourceInput[]; actor?: string | null; ts: string;
  event?: Extract<ObsEvent, 'add' | 'import'>;
}): string {
  const rootId = randomUUID();
  const obsId = randomUUID();
  const order = nextProjectionOrder(db, a.entityId);
  db.prepare(`INSERT INTO observation_roots (root_id, entity_id, projection_order, created_at)
              VALUES (?, ?, ?, ?)`).run(rootId, a.entityId, order, a.ts);
  db.prepare(`INSERT INTO entity_observations
    (observation_id, root_id, entity_id, revision_no, projection_order,
     content, status, supersedes_id, recorded_at, superseded_at)
    VALUES (?, ?, ?, 1, ?, ?, ?, NULL, ?, NULL)`)
    .run(obsId, rootId, a.entityId, order, a.content, a.status, a.ts);

  // 출처를 모르면 source 행을 만들지 않는다.
  // source_ref 가 NOT NULL 인 것은 "행을 반드시 만들라"는 뜻이 아니다.
  // sources 가 생략됐는데 conversation/unspecified 를 넣으면 "대화에서 왔다"는
  // 사실을 발명하는 것이고, provenance 의 목적과 정반대다
  // (advisor 구현리뷰 r1 발견 5). unknown 은 0행으로 표현한다.
  if (a.sources?.length) linkSources(db, obsId, a.sources, a.ts);

  recordEvent(db, { rootId, event: a.event ?? 'add', toId: obsId,
                    actor: a.actor ?? null, ts: a.ts });
  return obsId;
}

export const OLD_TEXT_REQUIRED =
  'old_text is required: words from the observation you mean to replace, such as the text you searched for. ' +
  'Nothing was changed. The correction goes through only if observation_id points to an active observation ' +
  'containing those words and no other active observation of the entity contains them. ' +
  'Call again with {observation_id, old_text, content, change_kind, reason}.';

// 유니코드 표기(NFC/NFD)와 줄바꿈·연속 공백만 다른 말은 같은 말로 본다.
const words = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

// 번호만으로는 호출자가 뜻한 줄인지 알 수 없다. 2026-08-01 에 바로 앞줄의 번호로 고친 것이 오류 없이 저장돼
// 다섯 달 동안 드러나지 않았다. 그래서 고치려는 줄의 말을 함께 받아 번호와 맞춰 본다.
// 오류에 번호가 가리키는 줄의 글을 싣지 않는다: 호출자가 그 글을 베껴 다시 부르면 이 확인이 뜻을 잃는다.
//
// 줄 전체와 같다는 이유로 조용히 통과시키지 않는다. 짧은 줄이 긴 줄에 통째로 들어 있으면 검색(limit 1)이 짧은 줄의
// 번호를 주고, 긴 줄을 뜻한 호출이 그대로 통과한다. 더 길게 적을 수 없는 줄(똑같은 줄·긴 줄에 든 줄·빈 줄)은
// 호출자가 whole_line 으로 「그 줄은 이 글이 전부」라고 밝혀야 고친다.
function assertMeantLine(db: Database.Database, target: { observation_id: string; entity_id: string },
                         oldText: string, wholeLine: boolean): void {
  // 글자(letter)가 하나도 없으면 어느 줄인지 말해 주지 않는다. 날짜 머리말은 엔진이 붙인 표시라서 치지 않는다.
  if (!wholeLine && !/\p{L}/u.test(stripDatePrefix(oldText.trim()))) {
    throw new Error('old_text must contain words of the observation itself: blank text, punctuation, numbers or the ' +
      '[date] label alone do not identify it. Nothing was changed. If the line you mean has nothing else, pass its ' +
      'whole text and whole_line: true.');
  }

  const rows = db.prepare(`SELECT observation_id, content FROM entity_observations
                           WHERE entity_id = ? AND status = 'active'`).all(target.entity_id) as
    Array<{ observation_id: string; content: string }>;
  const given = words(oldText);
  // 견주는 대상은 머리말까지 포함한 줄 전체다. 머리말을 떼고 견주면 거기 적힌 말이 겹쳐도 못 본다.
  let found = rows.filter(({ content }) => wholeLine ? words(content) === given : words(content).includes(given));
  // 공백·유니코드 표기만 다른 줄이 함께 맞으면 글자까지 같은 쪽이 호출자가 뜻한 줄이다. 그런 줄이 없으면 아래에서
  // 거절한다. 번호가 고르는 것은 글자까지 똑같은 줄 사이에서만이다.
  if (wholeLine && found.some(r => r.content === oldText)) found = found.filter(r => r.content === oldText);
  const matches = found.map(r => r.observation_id);

  if (!matches.includes(target.observation_id)) {
    const where = matches.length === 0
      ? 'No active observation of this entity matches. Read the line with getObservationHistory({observation_id}) ' +
        'and check that it is the one you mean before you call again.'
      : matches.length === 1
        ? `It is in observation ${matches[0]}. If that is the one you mean, call again with that observation_id.`
        : `It is in ${matches.length} other active observations. ` +
          (wholeLine ? 'Call again with the observation_id of the one you mean.'
            : 'Use more words from the one you mean to find its observation_id.');
    throw new Error(`old_text is not ${wholeLine ? 'the whole text (including its leading [date]) of' : 'in'} observation ` +
      `${target.observation_id}. Nothing was changed. ${where}`);
  }
  if (!wholeLine && matches.length > 1) {
    throw new Error(`old_text is in ${matches.length} active observations of this entity, so it does not show which one ` +
      'you mean. Nothing was changed. Use more words from the one you mean. Only if that line says nothing more, pass its ' +
      'whole text including the leading [date] and whole_line: true.');
  }
  if (wholeLine && new Set(found.map(r => r.content)).size > 1) {
    throw new Error(`old_text matches ${matches.length} active observations that differ only in spacing or Unicode form. ` +
      'Nothing was changed. Pass the text of the one you mean exactly as getObservationHistory returns it.');
  }
}

// §4.4 복합 전이: ①구 active -> superseded ②신규 revision -> active ③correct event.
// 셋이 한 트랜잭션 안에서 일어나야 한다 — 호출자가 mutateEntityAndInvalidate 로 감싼다.
export function correctRevision(db: Database.Database, a: {
  observationId: string; oldText: string; wholeLine?: boolean; content: string;
  changeKind: 'correction' | 'world_change';
  reason?: string | null; actor?: string | null; ts: string;
}): { observationId: string; replaced: string } {
  const cur = db.prepare(
    `SELECT observation_id, root_id, entity_id, revision_no, projection_order, status, content
     FROM entity_observations WHERE observation_id = ?`
  ).get(a.observationId) as {
    observation_id: string; root_id: string; entity_id: string;
    revision_no: number; projection_order: number; status: ObsStatus; content: string;
  } | undefined;

  if (!cur) throw new Error(`observation ${a.observationId} not found`);
  if (cur.status !== 'active')
    throw new Error(`cannot correct an observation in status '${cur.status}' — only 'active' (spec §4.4)`);
  assertMeantLine(db, cur, a.oldText, a.wholeLine === true);

  const newId = randomUUID();
  // ① 구 행을 먼저 superseded 로. active-per-root 부분 UNIQUE 때문에 순서가 계약이다.
  db.prepare(`UPDATE entity_observations SET status='superseded', superseded_at=? WHERE observation_id=?`)
    .run(a.ts, cur.observation_id);
  // ② 신규 revision. projection_order 는 전임자 상속 = 배열 위치가 움직이지 않는다.
  db.prepare(`INSERT INTO entity_observations
    (observation_id, root_id, entity_id, revision_no, projection_order,
     content, status, supersedes_id, recorded_at, superseded_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL)`)
    .run(newId, cur.root_id, cur.entity_id, cur.revision_no + 1, cur.projection_order,
         a.content, cur.observation_id, a.ts);
  // ③ event
  recordEvent(db, { rootId: cur.root_id, event: 'correct', fromId: cur.observation_id,
                    toId: newId, changeKind: a.changeKind, reason: a.reason ?? null,
                    actor: a.actor ?? null, ts: a.ts });
  return { observationId: newId, replaced: cur.content };
}

// §4.4 전이 표를 코드로. 표에 없는 조합은 거부한다 — 'superseded' 는 종착이다.
const ALLOWED: Record<ObsStatus, Array<{ to: ObsStatus; event: 'retract' | 'restore' | 'approve' | 'decline' }>> = {
  active:      [{ to: 'retracted', event: 'retract' }],
  retracted:   [{ to: 'active',    event: 'restore' }],
  provisional: [{ to: 'active',    event: 'approve' },
                { to: 'retracted', event: 'decline' }],
  superseded:  [],
};

export function transitionStatus(db: Database.Database, a: {
  observationId: string; event: 'retract' | 'restore' | 'approve' | 'decline';
  reason?: string | null; actor?: string | null; ts: string;
}): void {
  const cur = db.prepare(
    `SELECT observation_id, root_id, entity_id, status FROM entity_observations WHERE observation_id = ?`
  ).get(a.observationId) as { observation_id: string; root_id: string;
                              entity_id: string; status: ObsStatus } | undefined;
  if (!cur) throw new Error(`observation ${a.observationId} not found`);

  const allowed = (ALLOWED[cur.status] ?? []).find(x => x.event === a.event);
  if (!allowed) {
    throw new Error(
      `illegal transition: '${a.event}' from status '${cur.status}' is not in the §4.4 table` +
      (cur.status === 'superseded'
        ? " — 'superseded' is terminal; create a new revision instead"
        : ''));
  }

  db.prepare(`UPDATE entity_observations SET status = ? WHERE observation_id = ?`)
    .run(allowed.to, cur.observation_id);
  recordEvent(db, { rootId: cur.root_id, event: a.event, fromId: cur.observation_id,
                    toId: cur.observation_id, reason: a.reason ?? null,
                    actor: a.actor ?? null, ts: a.ts });
}
