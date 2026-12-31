import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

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

const oldTextRequired = (verb: string, kind: string, args: string) =>
  `old_text is required: words from the observation you mean to ${verb}, such as the text you searched for. ` +
  `Nothing was changed. The call goes through only if those words are in the ${kind} that observation_id points to ` +
  `and in no other ${kind} of the entity. Call again with {${args}}.`;
export const OLD_TEXT_REQUIRED = {
  correct: oldTextRequired('replace', 'active observation', 'observation_id, old_text, content, change_kind, reason'),
  retract: oldTextRequired('retract', 'active observation', 'observation_id, old_text, reason'),
  purge: oldTextRequired('erase', 'revision', 'observation_id, old_text, confirm'),
};

// 번호만으로는 호출자가 뜻한 줄인지 알 수 없다. 2026-08-01 에 바로 앞줄의 번호로 고친 것이 오류 없이 저장돼
// 다섯 달 동안 드러나지 않았다. 그래서 뜻한 줄의 말을 함께 받아 번호와 맞춰 본다(correct · retract · purge).
// 오류에 번호가 가리키는 줄의 글을 싣지 않는다: 호출자가 그 글을 베껴 다시 부르면 이 확인이 뜻을 잃는다.
//
// 줄 전체와 같다는 이유로 조용히 통과시키지 않는다. 짧은 줄이 긴 줄에 통째로 들어 있으면 검색(limit 1)이 짧은 줄의
// 번호를 주고, 긴 줄을 뜻한 호출이 그대로 통과한다. 더 길게 적을 수 없는 줄(똑같은 줄·긴 줄에 든 줄·빈 줄)은
// 호출자가 whole_line 으로 「그 줄은 이 글이 전부」라고 밝혀야 한다.
//
// among = 견줄 범위. correct·retract 는 살아 있는 줄만 다루므로 'active'. purge 는 지난 판본도 지우고 되돌릴 수 없으므로
// 'all' = entity 의 모든 판본이다. 같은 줄의 다른 판본도 세어, 어느 판본부터 지울지까지 말로 가리게 한다.
export function assertMeantLine(db: Database.Database, target: { observation_id: string; entity_id: string },
                                oldText: string, wholeLine: boolean, among: 'active' | 'all' = 'active'): void {
  const kind = among === 'active' ? 'active observation' : 'revision';
  // 짝 잃은 서로게이트는 어떤 저장된 글과도 같지 않은데, 이모지 앞 반쪽만으로 다른 이모지에 걸린다.
  if (/[\uD800-\uDFFF]/u.test(oldText)) {
    throw new Error('old_text is cut inside a character. Nothing was changed. Pass whole characters.');
  }
  // 글자(letter)가 하나도 없으면(빈 말·부호·숫자·날짜) 어느 줄인지 말해 주지 않는다.
  if (!wholeLine && !/\p{L}/u.test(oldText)) {
    throw new Error('old_text must contain words of the observation itself: blank text, punctuation, numbers or a ' +
      'date alone do not identify it. Nothing was changed. If the line you mean has nothing else, pass its ' +
      'whole text and whole_line: true.');
  }

  const rows = db.prepare(`SELECT observation_id, content FROM entity_observations
                           WHERE entity_id = ? AND (? = 'all' OR status = 'active')`).all(target.entity_id, among) as
    Array<{ observation_id: string; content: string }>;
  const given = oldText.normalize('NFC');
  // 견주는 대상은 날짜 머리말까지 포함한 줄 전체다. 머리말을 떼고 견주면 거기 적힌 말이 겹쳐도 못 본다.
  // 공백 차이는 봐주지 않는다. 봐주면 뜻한 줄이 이미 고쳐져 없을 때 공백만 다른 옆줄이 통과한다.
  //
  // matches = 통과할 수 있는 줄. shared = 말이 겹치는 줄의 수로, 적힌 그대로만 맞는 줄도 센다(getObservationHistory 의
  // contains 가 찾는 줄을 빠뜨리지 않는다). 그런 줄은 통과시키지 않는다: 풀어 쓴 자모끼리는 「대가」가 「대각선」의 앞부분과 맞는다.
  const matches: string[] = [];
  let shared = 0;
  for (const { observation_id, content } of rows) {
    const match = wholeLine ? content === oldText : content.normalize('NFC').includes(given);
    if (match) matches.push(observation_id);
    if (match || (!wholeLine && content.includes(oldText))) shared++;
  }

  if (!matches.includes(target.observation_id)) {
    const where = matches.length === 0
      ? `No ${kind} of this entity matches. Read the line with getObservationHistory({observation_id}) ` +
        'and check that it is the one you mean before you call again.'
      : shared === 1
        ? `It is in observation ${matches[0]}. If that is the one you mean, call again with that observation_id.`
        : `It is in ${shared} ${kind}s. ` +
          (wholeLine ? 'Call again with the observation_id of the one you mean.'
            : 'Use more words from the one you mean to find its observation_id.');
    throw new Error(`old_text is not ${wholeLine ? 'exactly the whole text (with its leading [date], spacing and line breaks) of' : 'in'} observation ` +
      `${target.observation_id}. Nothing was changed. ${where}`);
  }
  if (!wholeLine && shared > 1) {
    throw new Error(`old_text is in ${shared} ${kind}s of this entity, so it does not show which one ` +
      'you mean. Nothing was changed. Use more words from the one you mean. Only if that line says nothing more, pass its ' +
      'whole text including the leading [date] and whole_line: true.');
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
  // retract 의 호출자가 뜻한 줄. deleteObservations 는 글로 줄을 찾았으므로 넘기지 않는다.
  meant?: { oldText: string; wholeLine: boolean };
}): { content: string } {
  const cur = db.prepare(
    `SELECT observation_id, root_id, entity_id, status, content FROM entity_observations WHERE observation_id = ?`
  ).get(a.observationId) as { observation_id: string; root_id: string;
                              entity_id: string; status: ObsStatus; content: string } | undefined;
  if (!cur) throw new Error(`observation ${a.observationId} not found`);

  const allowed = (ALLOWED[cur.status] ?? []).find(x => x.event === a.event);
  if (!allowed) {
    throw new Error(
      `illegal transition: '${a.event}' from status '${cur.status}' is not in the §4.4 table` +
      (cur.status === 'superseded'
        ? " — 'superseded' is terminal; create a new revision instead"
        : ''));
  }
  if (a.meant) assertMeantLine(db, cur, a.meant.oldText, a.meant.wholeLine);

  db.prepare(`UPDATE entity_observations SET status = ? WHERE observation_id = ?`)
    .run(allowed.to, cur.observation_id);
  recordEvent(db, { rootId: cur.root_id, event: a.event, fromId: cur.observation_id,
                    toId: cur.observation_id, reason: a.reason ?? null,
                    actor: a.actor ?? null, ts: a.ts });
  return { content: cur.content };
}
