# 도구 설명 대조표

기준은 `cc3c407`의 [tools/list 고정본](../../../test/fixtures/tools-list-6.5.0.json)이다. 같은 도구의 여러 문단에 반복된 사실은 한 번만 적었다. 인자 이름, 자료형, 필수 여부, 열거값과 기본값은 C2가 설명을 제외한 스키마 전체로 비교한다. 인자 모양을 되풀이한 예시는 해당 인자와 함께 대조했다.

코드 좌표에서 숫자만 쓴 곳은 `index.ts`의 줄 번호다. README.md는 저장소 루트에 있고 다른 파일은 `src/` 아래 경로다. 관찰 관련 표에서 `lifecycle.ts`, `projection.ts`, `history.ts`, `date-prefix.ts`, `schema.ts`는 `src/observations/`에 있다. ‘뺌’으로 표시한 잘못된 주장 옆에는 실제 동작을 적었다.

## 엔티티와 관계

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| createEntities | 여러 엔티티를 한 번에 생성 | 인자 설명 entities | | 1594–1619 |
| createEntities | 고유 이름으로 ID 자동 생성 | 설명, 인자 설명 name | | 1553–1593, history.ts 9–31 |
| createEntities | 사용자 지정 유형으로 분류 | 인자 설명 entityType | | 1614–1641 |
| createEntities | 유형으로 검색 결과를 걸러냄 | 뺌 | 코드와 다름. searchNodes에는 엔티티 유형 필터가 없다 | 2451–2455, 2534–2546 |
| createEntities | 관찰 배열로 맥락과 근거 기록 | 인자 설명 observations, sources | | 1644–1677 |
| createEntities | 기본 active. provisional은 승인 전까지 검색에서 숨김 | 인자 설명 status | | 1667–1669, projection.ts 7–18 |
| createEntities | 출처 종류, 식별자, 선택적 해시를 기록하고 모르면 생략 | 인자 설명 sources, source_kind, source_ref, source_hash | | 1655–1669, lifecycle.ts 36–45, 69–74 |
| createEntities | 기존 활성 본문과 중복되면 새 출처만 연결 | 설명. 응답의 observation_ids에서 해당 줄 자리만 null | | 1644–1665, 1682–1686 |
| createEntities | 기존 엔티티 무시 | 뺌 | 코드와 다름. 기존 이름에도 관찰을 추가하며 빈 문자열이나 CONCEPT 이외의 유형은 갱신한다고 설명에 명시 | 1630–1685 |
| createEntities | 임의 메타데이터 입력 지원 | 뺌 | 코드와 다름. 새 행의 metadata는 빈 객체로 고정된다 | 1630–1634, tools/knowledge-graph-tools.ts 29–44 |
| createEntities | 유사한 이름을 먼저 검색 | 설명. search_nodes를 searchNodes로 정정 | | 2451–2469, 6012–6030 |
| createEntities | 관계 생성 전에 양쪽을 미리 생성해야 함 | 뺌 | 코드와 다름. createRelations가 없는 쪽을 만든다 | 1708–1717 |
| createEntities | 이름 규칙, 계층화, 도메인별 예, 일괄 처리 성능 권고 | 뺌 | 일반론 | 1594–1619 |
| createRelations | 여러 관계를 묶어서 생성 | 인자 설명 relations | | 1708–1722 |
| createRelations | 출발지에서 도착지로 향하는 관계 | 설명, 인자 설명 from, to | | 1708–1740 |
| createRelations | 사용자 지정 관계 유형 | 인자 설명 relationType | | 1725–1740 |
| createRelations | 없는 끝점 자동 생성 | 설명. 기본 유형 CONCEPT 명시 | | 1710–1716 |
| createRelations | 두 엔티티가 이미 있어야 함 | 뺌 | 코드와 다름. 같은 문단의 자동 생성과도 모순 | 1712–1714 |
| createRelations | 같은 관계 중복 방지 | 설명. 새로 삽입한 관계만 반환 | | 1716–1741 |
| createRelations | 양방향 관계 인식 | 뺌 | 코드와 다름. 역방향을 만들지 않는다. 양방향 탐색은 getNeighbors에서 수행 | 1725–1741, 2330–2336 |
| createRelations | 생성 시 신뢰도와 메타데이터 지정 | 뺌 | 코드와 다름. 1과 빈 객체로 생성한다. 설명에 updateRelations 안내 | 1732–1739, 2241–2248 |
| createRelations | 동사형 명명, 온톨로지 구성, 일괄 처리 권고 | 뺌 | 일반론 | 1708–1741 |
| addObservations | 기존 엔티티가 필요함 | 설명 | | 1759–1764 |
| addObservations | 여러 엔티티와 줄을 묶어 추가 | 인자 설명 observations, entityName, contents | | 1743–1764, 1778–1809 |
| addObservations | 덧붙이기만 하므로 상충하는 활성 관찰은 함께 검색됨 | 설명 | | 1779–1800, projection.ts 7–18 |
| addObservations | 고칠 때 correctObservation, 거둘 때 retractObservation | 설명 | | 1823–1849, 1874–1882 |
| addObservations | 유효한 머리 날짜가 없으면 [YYYY-MM-DD]를 붙임 | 설명 | | 1542–1549, date-prefix.ts 58–82, 96–100 |
| addObservations | RAG_MEMORY_CALENDAR_TZ 기준, 기본 UTC | 설명 | | 514, date-prefix.ts 34–47 |
| addObservations | 설정한 달력 확인 위치 | 뺌 | 다른 칸과 겹침. getKnowledgeGraphStats 설명의 server.calendar_timezone | 5503–5509 |
| addObservations | 중복 비교에서 날짜와 대괄호 안 메모를 제외 | 설명. 이 규칙은 추가할 때 중복을 가리는 데만 적용 | | 1767–1783, 2123–2126, date-prefix.ts 85–94, lifecycle.ts 118–129 |
| addObservations | 같은 활성 본문에 새 출처를 주면 근거만 연결 | 설명 | | 1781–1793, lifecycle.ts 34–46 |
| addObservations | 입력 줄마다 영속 판 ID를 반환하고 중복 자리는 null | 인자 설명 contents, 설명 | | 1789–1810, lifecycle.ts 58–78 |
| addObservations | 출처는 본문과 별도로 기록하고 모르면 생략 | 인자 설명 sources, source_kind, source_ref, source_hash | | lifecycle.ts 36–45, 69–74 |
| addObservations | active 기본값과 provisional의 검색 제외 | 인자 설명 status | | 1667–1669, 1794–1797, projection.ts 7–18 |
| addObservations | 판 이력을 읽는 도구 | 설명 getObservationHistory | | 1957–1961 |
| addObservations | 사실성, 용어 통일, 주제별 분류, 기록 시점 권고 | 뺌 | 일반론 | 1754–1813 |
| updateRelations | 기존 관계를 from, to, relationType으로 식별 | 설명 | | 1692–1706, 2211–2237 |
| updateRelations | 지정한 칸만 제자리에서 갱신 | 설명 | | 2238–2266 |
| updateRelations | 신뢰도 0부터 1까지 | 인자 설명 confidence | | tools/knowledge-graph-tools.ts 273–280 |
| updateRelations | 새 메타데이터 객체로 갱신 | 인자 설명 metadata. 객체 전체 교체 | | 2245–2248 |
| updateRelations | 신뢰도 조정 시점과 품질 개선 권고 | 뺌 | 일반론 | 2211–2266 |

## 관찰의 수정과 이력

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| correctObservation | 활성 판만 수정 | 설명 | | lifecycle.ts 166–169 |
| correctObservation | 옛 판은 superseded로 보존하고 새 판은 active | 설명 | | lifecycle.ts 171–185 |
| correctObservation | 관찰 배열에서 같은 자리를 유지 | 설명 | | lifecycle.ts 175–181 |
| correctObservation | 검색은 새 본문만, 옛 본문은 이력에서 조회 | 설명 | | projection.ts 7–18, history.ts 116–145 |
| correctObservation | ID 외에 의도한 줄에서 직접 고른 말로 확인 | 인자 설명 old_text | | lifecycle.ts 101–118 |
| correctObservation | 대상과 불일치하면 항상 거부. 다른 활성 줄과 겹치는 문구는 whole_line이 꺼져 있을 때만 거부 | 인자 설명 old_text | | lifecycle.ts 126–149, 169 |
| correctObservation | 대소문자·공백·줄바꿈을 구분. whole_line이 꺼져 있으면 유니코드 글자(\p{L})가 하나 이상 필요하고 NFC와 NFD를 같게 비교 | 인자 설명 old_text | | lifecycle.ts 109–129 |
| correctObservation | 다른 줄과 같거나 그 안에 포함되거나 구별할 글자가 없으면 줄 전체를 지정 | 인자 설명 whole_line. 기본 false. true이면 날짜·공백·줄바꿈·유니코드 표기까지 일치해야 하며 같은 줄은 observation_id로 구별 | | lifecycle.ts 109–113, 127–148 |
| correctObservation | 새 글과 선택적 사유를 기록 | 인자 설명 content, reason | | 1823–1844 |
| correctObservation | 오류 정정이 기본이며 사실이 바뀌면 world_change | 인자 설명 change_kind | | 1823–1826, lifecycle.ts 182–185 |
| correctObservation | 새 판 ID 반환. replaced의 옛 ID와 본문을 보고 대상 확인 | 설명 | | 1846–1848 |
| correctObservation | 지웠다 추가하면 교정 이력이 연결되지 않음 | 뺌 | 다른 칸과 겹침. 설명의 판 보존과 addObservations의 수정 안내 | lifecycle.ts 58–67, 175–185 |
| retractObservation | 대체할 글이 없을 때 active만 retracted로 전환 | 설명 | | 1874–1881, lifecycle.ts 190–196 |
| retractObservation | 검색에서 숨기되 글과 이력을 보존 | 설명 | | lifecycle.ts 218–225, projection.ts 7–18 |
| retractObservation | ID를 생성·추가 응답 또는 이력에서 얻음 | 인자 설명 observation_id | | 1682–1686, 1807–1811, history.ts 126–140 |
| retractObservation | 조회한 줄을 무작정 복사하지 않고 의도한 말로 확인 | 인자 설명 old_text | | lifecycle.ts 101–118, 218 |
| retractObservation | 대상과 불일치하면 항상 거부. 다른 활성 줄과 겹치는 문구는 whole_line이 꺼져 있을 때만 거부 | 인자 설명 old_text | | lifecycle.ts 126–149 |
| retractObservation | 대소문자·공백·줄바꿈을 구분. whole_line이 꺼져 있으면 유니코드 글자(\p{L})가 하나 이상 필요하고 NFC와 NFD를 같게 비교 | 인자 설명 old_text | | lifecycle.ts 109–129 |
| retractObservation | 다른 줄과 같거나 그 안에 포함되거나 구별할 글자가 없으면 줄 전체를 지정 | 인자 설명 whole_line. 기본 false. true이면 날짜·공백·줄바꿈·유니코드 표기까지 일치해야 하며 같은 줄은 observation_id로 구별 | | lifecycle.ts 109–113, 127–148 |
| retractObservation | 선택적 사유를 기록 | 인자 설명 reason | | lifecycle.ts 222–224 |
| retractObservation | 응답 본문을 확인하고 실수면 restoreObservation으로 복원 | 설명 | | 1874–1885 |
| retractObservation | 응답에 observation_id, status, content가 함께 포함됨 | 설명 | | 1874–1881 |
| retractObservation | superseded는 전환할 수 없는 종료 상태 | 뺌 | 다른 칸과 겹침. 설명에서 허용하는 출발 상태를 한정 | lifecycle.ts 189–196, 210–216 |
| retractObservation | superseded도 새 판으로 교정하라는 안내 | 뺌 | 코드와 다름. superseded는 종료 상태이며 직접 수정도 거부 | lifecycle.ts 166–169, 189–196 |
| restoreObservation | 잘못 거둔 retracted 판만 active로 복원 | 설명 | | 1883–1885, lifecycle.ts 189–196 |
| restoreObservation | 검색에 다시 나타나고 이력은 보존 | 설명 | | lifecycle.ts 220–225, projection.ts 7–18 |
| restoreObservation | 판 ID와 선택적 사유 | 인자 설명 observation_id, reason | | 1883–1885, lifecycle.ts 222–224 |
| restoreObservation | superseded는 전환할 수 없는 종료 상태 | 뺌 | 다른 칸과 겹침. 설명에서 허용하는 출발 상태를 한정 | lifecycle.ts 189–196, 210–216 |
| restoreObservation | superseded를 직접 교정하라는 안내 | 뺌 | 코드와 다름. active만 수정 가능 | lifecycle.ts 166–169, 195 |
| approveObservation | provisional만 active로 승인 | 설명 | | 1886–1888, lifecycle.ts 189–196 |
| approveObservation | 검색에 나타나고 이력은 보존 | 설명 | | lifecycle.ts 220–225, projection.ts 7–18 |
| approveObservation | 판 ID와 선택적 사유 | 인자 설명 observation_id, reason | | 1886–1888, lifecycle.ts 222–224 |
| approveObservation | superseded는 전환할 수 없는 종료 상태 | 뺌 | 다른 칸과 겹침. 설명에서 허용하는 출발 상태를 한정 | lifecycle.ts 189–196, 210–216 |
| approveObservation | superseded를 직접 교정하라는 안내 | 뺌 | 코드와 다름. active만 수정 가능 | lifecycle.ts 166–169, 195 |
| declineObservation | provisional만 retracted로 거절 | 설명 | | 1889–1891, lifecycle.ts 189–196 |
| declineObservation | 검색에서 제외하되 제안 기록 보존 | 설명 | | lifecycle.ts 220–225, projection.ts 7–18 |
| declineObservation | 판 ID와 필수 사유 | 설명, 인자 설명 observation_id, reason | | 1889–1891, tools/knowledge-graph-tools.ts 334–340, 357–361 |
| declineObservation | superseded는 전환할 수 없는 종료 상태 | 뺌 | 다른 칸과 겹침. 설명에서 허용하는 출발 상태를 한정 | lifecycle.ts 189–196, 210–216 |
| declineObservation | superseded를 직접 교정하라는 안내 | 뺌 | 코드와 다름. active만 수정 가능 | lifecycle.ts 166–169, 195 |
| purgeObservation | 보통 retractObservation을 쓰고 실제 삭제가 필요할 때만 사용 | 설명 | | 1911–1921 |
| purgeObservation | 지정한 판부터 같은 root의 후속 판 전체를 영구 삭제 | 설명, 인자 설명 observation_id | | 1931–1949 |
| purgeObservation | 확인값은 정확히 PURGE | 인자 설명 confirm | | 1916–1921 |
| purgeObservation | 조회 결과를 그대로 복사하지 않고 의도한 말로 확인 | 인자 설명 old_text | | 1932, lifecycle.ts 101–149 |
| purgeObservation | 민감한 말은 피함 | 설명. 지우려는 개인정보를 whole_line을 켰을 때도 old_text에 다시 쓰지 않도록 명시. 호출 기록에 남을 수 있다 | | 1907–1916, 1940–1954 |
| purgeObservation | 대상과 불일치하면 변경 거부. whole_line이 꺼져 있을 때만 과거·철회 판을 포함한 모든 판에서 겹침 검사 | 인자 설명 old_text | | 1932, lifecycle.ts 101–149 |
| purgeObservation | 대소문자·공백·줄바꿈을 구분. whole_line이 꺼져 있으면 유니코드 글자(\p{L})가 하나 이상 필요하고 NFC와 NFD를 같게 비교 | 인자 설명 old_text | | lifecycle.ts 109–129 |
| purgeObservation | 다른 줄과 같거나 그 안에 포함되거나 구별할 글자가 없으면 줄 전체를 지정 | 인자 설명 whole_line. 기본 false. true이면 날짜·공백·줄바꿈·유니코드 표기까지 일치해야 하며 같은 줄은 observation_id로 구별 | | lifecycle.ts 109–113, 127–148 |
| purgeObservation | root와 배열 순번 유지 | 설명 | | 1934–1949, lifecycle.ts 12–18 |
| purgeObservation | 관련 이벤트 삭제 | 설명. 출처 삭제도 명시 | | 1943–1949, schema.ts 36 |
| purgeObservation | 삭제 수와 각 판 번호·상태를 오래된 순으로 반환. 본문 생략 | 설명. ID도 제외 | | 1923–1928, 1940–1955 |
| purgeObservation | 세 판 중 둘째 판부터 지우는 예 | 뺌 | 다른 칸과 겹침. 설명의 삭제 범위 | 1934–1949 |
| getObservationHistory | 옛 판을 받는 유일한 곳 | 뺌 | 코드와 다름. exportGraph도 모든 판을 내보낸다. 설명에서는 유일한 개별 이력 조회로 한정 | 1957–1961, 4434–4452 |
| getObservationHistory | 일반 검색에는 활성 판만 노출 | 설명 | | projection.ts 7–18 |
| getObservationHistory | 세 선택자 중 정확히 하나 | 설명 | | history.ts 50–65 |
| getObservationHistory | 이름으로 전체, 판 ID로 소속 root, root ID로 한 관찰 조회 | 인자 설명 entity_name, observation_id, root_id | | history.ts 75–90 |
| getObservationHistory | roots 배열에 논리 관찰별 오래된 순서의 판, 상태, 출처, 사건 반환 | 설명 | | history.ts 116–149 |
| getObservationHistory | 큰 답을 status, contains, limit으로 축소 | 설명 | | history.ts 93–115 |
| getObservationHistory | 상태 선택과 비어 있지 않은 대소문자 구분 부분 문자열 | 인자 설명 status, contains | | history.ts 65–73, 96–103 |
| getObservationHistory | 양의 정수 limit은 최근 일치 판을 가진 root 수를 제한 | 인자 설명 limit. 한 root에 여러 판이 포함될 수 있음 | | history.ts 69–73, 105–115 |
| getObservationHistory | 필터 시 matched_roots는 제한 전 수 | 설명 | | history.ts 105–115, 147–149 |
| getObservationHistory | active와 본문 일부로 수정·철회할 판 ID 찾기 | 설명 | | history.ts 96–103, 126–140 |
| getObservationHistory | 감사나 사실 검토를 권하는 여러 예 | 뺌 | 일반론 | history.ts 45–50 |

## 검색과 문맥

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| hybridSearch | 문서 조각의 벡터와 FTS5 BM25 결합 | 설명. 그래프 조각도 포함 | | 4946–4978, 5028–5056, 5255–5288 |
| hybridSearch | 자연어 질문이나 정확한 식별자 검색 | 인자 설명 query | | 4939–4949, 5037–5054 |
| hybridSearch | 기본 점수는 각 목록에 있을 때만 1/(60+순위)를 더함 | 설명 | | 5029–5036, 5247–5253 |
| hybridSearch | FTS 단독 일치도 상위에 진입 가능 | 설명 | | 5057–5087, 5247–5253, 5290–5296 |
| hybridSearch | relevance_score는 한 호출 안에서만 비교하는 순위 점수 | 설명 | | 5030–5036, 5247–5253 |
| hybridSearch | 최대 2/61, 유사도나 확률로 해석 금지 | 뺌 | 다른 칸과 겹침. 설명의 두 순위 항에서 최대값을 계산할 수 있다 | 5031–5035, 5247–5253 |
| hybridSearch | 벡터 유사도, FTS 가점, 연결 엔티티 표시 | 설명. fts_boost는 조건부 | | 5274–5287 |
| hybridSearch | 기본 그래프 끔, 명시적으로 켜는 실험 기능 | 설명, 인자 설명 useGraph | | 4897, 5035–5036, 6036–6040 |
| hybridSearch | 그래프는 관련 엔티티 연결로 순서만 바꾸며 후보를 늘리지 않음 | 설명 | | 5087–5137, 5170–5228, 5251–5253 |
| hybridSearch | 그래프 탐색은 openNodes 다음 getNeighbors | 설명 | | 2297–2345, 2624–2657 |
| hybridSearch | 그래프를 켜면 순위가 나빠질 수 있어 하위 호환이나 평가용으로만 권장 | 인자 설명 useGraph. 일반 검색은 false. 켜면 기본 순위 결합 대신 이전 점수식 사용 | | 4897, 5035–5036, 5177–5227, 5247–5253 |
| hybridSearch | 세 말뭉치에서 약 40%가 상위 5개 밖으로 밀렸다는 수치 | 뺌 | 일반론. 특정 실험 수치를 호출 결과로 보장할 수 없다 | 5170–5228, 5247–5253 |
| hybridSearch | 그래프가 풍부할수록 검색에 유리함 | 뺌 | 일반론. 기본 호출은 그래프 재정렬을 하지 않는다 | 5035–5036, 5177–5181 |
| hybridSearch | limit은 결과 상한이면서 변형 쿼리별 두 색인에서 각각 최대 3배를 읽는 깊이 | 인자 설명 limit | | 5005–5008, 5052, 5292–5296 |
| hybridSearch | limit이 달라지면 1위도 바뀔 수 있어 비교 시 고정 | 인자 설명 limit | | 5007, 5052, 5292–5296 |
| hybridSearch | full_context_available은 원문 조회 가능 여부. 증거 검증은 별도 | 설명. 미리보기 대신 getDetailedContext에서 evidence_status 확인 | | 5141–5169, 5284, 5444–5449 |
| hybridSearch | scope는 검색 범위만 제한하며 접근 제어 기능은 없음 | 인자 설명 scope. 일치하는 문서 조각만 남고 엔티티·관계 조각은 모두 제외 | | searchScope.ts 71–84, 4943–4978, 5044–5053, 5291–5296 |
| hybridSearch | 한 가지 이상 필터를 교집합으로 적용 | 인자 설명 scope | | searchScope.ts 13–22, 89–113 |
| hybridSearch | 정확한 ID 중 하나, 대소문자를 구분하는 접두어 | 인자 설명 documentIds, documentIdPrefix | | searchScope.ts 90–97 |
| hybridSearch | 유형 목록, 양 끝 포함 날짜, 시작일이 종료일 이하여야 함 | 인자 설명 types, createdSince, createdUntil, scope | | searchScope.ts 6–21, 100–112 |
| hybridSearch | 서버가 머리말의 type, created를 먼저 읽음. 키가 없을 때만 metadata.type, metadata.date 사용 | 인자 설명 scope | | searchScope.ts 47–68, 98–105 |
| hybridSearch | 무효·중복 필드는 누락 취급. ID 범위 안에서 필수값이 빠진 문서 수 보고 | 인자 설명 scope | | searchScope.ts 50–65, 80–112, 4919–4934 |
| hybridSearch | 질문을 넓혔다 줄이는 요령, 의사결정 전 검색 권고 | 뺌 | 일반론 | 4897–4918 |
| embedAllEntities | 전체 엔티티를 일괄 처리하여 의미 검색 벡터 저장 | 설명 | | 2908–2939, 2956–2982 |
| embedAllEntities | 이름·유형·관찰로 벡터 생성 | 설명. 관찰은 선별하고 길이 제한 | | 2672–2716 |
| embedAllEntities | 신규 엔티티는 자동 처리. 가져온 뒤 수동 갱신 가능 | 설명 | | 1594–1608, 2956–2982, 4785–4788 |
| embedAllEntities | 패턴 검색을 대체함 | 뺌 | 코드와 다름. FTS 대체 경로가 있다 | 2466–2470, 2554–2567 |
| embedAllEntities | 한 번만 실행하면 됨 | 뺌 | 일반론. 필요한 경우 다시 실행할 수 있다 | 2956–2973 |
| embedAllEntities | 진행 보고를 받음 | 뺌 | 코드와 다름. 진행 기록은 stderr이고 응답은 최종 집계 | 2890–2899, 2974–2982 |
| embedAllEntities | 모델 준비와 재실행 시점 권고 | 뺌 | 일반론 | 2956–2982 |
| getDetailedContext | 검색 결과의 chunk_id를 chunkId로 열어 전체 조각 조회 | 설명, 인자 설명 chunkId | | 5277–5281, 5318–5354, 5403–5411 |
| getDetailedContext | 문서 제목·메타데이터·연결 엔티티 반환 | 설명 | | 5356–5364, 5398–5411 |
| getDetailedContext | 기본으로 앞뒤 조각과 위치 포함 | 인자 설명 includeSurrounding | | 5366–5397, 6041–6042 |
| getDetailedContext | 그래프 조각은 문서 ID·제목이 null이고 source_kind, source_id 제공 | 설명 | | 5433–5449 |
| getDetailedContext | 엔티티 조각은 해당 엔티티와 활성 관찰 반환 | 설명 | | 5426–5435 |
| getDetailedContext | 관계 조각은 관계와 참조 상태 3종, 개별 근거 상태 3종 제공 | 설명 evidence_status, evidence_refs | | 5437–5449, kg/relation-evidence.ts 326–337 |
| getDetailedContext | refs_available은 현재 범위·해시 또는 활성 판이 일치한다는 뜻. 참이라는 보장은 없음 | 설명 | | kg/relation-evidence.ts 330–337, 362–409 |
| getDetailedContext | 중요한 결정을 하기 전 검토, 추가 검색 권고 | 뺌 | 일반론 | 5318–5329 |

## 문서와 통계

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| storeDocument | 본문과 메타데이터 보관 | 설명, 인자 설명 content, metadata | | 3651–3672 |
| storeDocument | 같은 ID는 덮어씀 | 설명. 이전 조각·벡터·엔티티 연결과 문서를 인용한 근거 조각도 삭제 | | 3658–3678, 4216–4248 |
| storeDocument | 자동 분할·임베딩·용어 추출 없이 필요한 후속 도구를 선택 | 설명 | | 3651–3678, 3681–3691, 4117–4139 |
| storeDocument | 읽기 좋은 ID, 저자 등 메타데이터, 전처리 권고 | 뺌 | 일반론 | 3651–3672 |
| chunkDocument | storeDocument 등으로 먼저 저장 | 설명 | | 3681–3691 |
| chunkDocument | 기존 조각을 교체 | 설명. 이전 벡터·엔티티 연결과 문서를 인용한 근거 조각도 삭제 | | 3702–3742, 4216–4248 |
| chunkDocument | 토큰 상한은 양의 정수 | 인자 설명 maxTokens | | 3398–3405 |
| chunkDocument | overlap 폐기, 생략 또는 0만 허용 | 설명, 인자 설명 overlap. 다른 값은 호출 실패 | | 3395–3405 |
| chunkDocument | Markdown 경계를 선호하며 절반 기준으로 짧은 절을 합침 | 설명 | | 3380–3393, chunkerC.ts 14–21, 181–218 |
| chunkDocument | 임베딩 전에 분할 | 뺌 | 다른 칸과 겹침. embedChunks 설명 | 3756–3763 |
| chunkDocument | 특정 토큰 수를 정밀도·문맥별로 추천 | 뺌 | 일반론 | 3398–3405 |
| embedChunks | 먼저 chunkDocument를 실행 | 설명 | | 3756–3763 |
| embedChunks | 문서의 모든 조각에 벡터 생성 | 설명. 자동 연결과 오류 확인도 명시 | | 3766–3798 |
| embedChunks | hybridSearch 자체에 이 호출이 필수 | 뺌 | 코드와 다름. FTS 단독 검색과 백그라운드 보충이 가능 | 3745–3748, 5000–5036, 5040–5053 |
| embedChunks | 모델 교체 시 재계산, 비용·품질 점검 권고 | 뺌 | 일반론 | 3751–3798 |
| extractTerms | 저장된 문서를 읽어 후보만 반환 | 설명 | | 4117–4139 |
| extractTerms | 엔티티 생성은 검토 후 createEntities로 별도 실행 | 설명 | | 4133–4139, 1594–1599 |
| extractTerms | 패턴, 대문자 단어와 최소 길이 설정 | 인자 설명 customPatterns, includeCapitalized, minLength | | 3322–3366 |
| extractTerms | 최소 길이가 모든 후보에 적용된다는 표현 | 뺌 | 코드와 다름. 약어와 한글은 별도 두 글자 기준 | 3331–3346 |
| extractTerms | 도메인에 맞게 후보를 선별하라는 권고 | 뺌 | 일반론 | 3322–3366 |
| linkEntitiesToDocument | 저장된 문서와 기존 엔티티 필요 | 설명. 없는 이름은 건너뜀 | | 4151–4164, 4174–4182 |
| linkEntitiesToDocument | 지정한 이름을 직접 연결해 그래프 검색에 사용 | 설명, 인자 설명 entityNames | | 4184–4198, 5146–5153, 5170–5228 |
| linkEntitiesToDocument | 본문에 없는 간접 관련 개념도 연결 가능 | 뺌 | 코드와 다름. 조각 안에서 이름이 일치해야 한다 | 4184–4194 |
| linkEntitiesToDocument | 검색 품질 향상 보장 | 뺌 | 일반론 | 5035–5036, 5247–5253 |
| getKnowledgeGraphStats | 현재 엔티티·관계 합계와 유형별 수 | 설명 | | 5455–5465, 5490–5498 |
| getKnowledgeGraphStats | 문서와 조각 수 | 설명 | | 5467–5473, 5499–5502 |
| getKnowledgeGraphStats | 벡터 색인 상태 | 설명. server.version, model_state와 coverage의 누락 수, 오류 시 null | | 5503–5528 |
| getKnowledgeGraphStats | 연결성 지표 반환 | 뺌 | 코드와 다름. analyzeGraphStructure에서 조회 | 5490–5529, 5780–5799 |
| getKnowledgeGraphStats | 성장 추세·이용량 분석 제공 | 뺌 | 코드와 다름. 현재 집계만 제공 | 5452–5529 |
| getKnowledgeGraphStats | 정기 점검, 작업 전후 비교, 지식 공백 확인 권고 | 뺌 | 일반론 | 5452–5529 |
| deleteDocuments | 단일 ID 또는 ID 배열 | 인자 설명 documentIds | | 4331–4338 |
| deleteDocuments | listDocuments로 ID 확인 후 영구 삭제 | 설명 | | 4252–4289, 4372–4391 |
| deleteDocuments | 조각과 벡터, 엔티티 연결도 제거 | 설명. 인용한 근거 조각도 제거 | | 4216–4248, 4268–4277 |
| deleteDocuments | 없는 문서나 오류가 있어도 나머지 계속 처리 | 설명 | | 4263–4266, 4344–4358 |
| deleteDocuments | 개별 결과와 성공·실패 수 반환 | 설명 | | 4344–4369 |
| deleteDocuments | 모든 관련 데이터와 고아 행 제거 보장 | 뺌 | 코드와 다름. 지정 문서의 조각과 연결을 정리하며 관찰 출처 전체를 지우지 않는다 | 4216–4248, schema.ts 34–41 |
| deleteDocuments | 백업·통계 비교·정리 시점 권고 | 뺌 | 일반론 | 4331–4369 |
| listDocuments | 분할·임베딩 여부와 무관하게 전체 ID와 생성 시각 반환 | 설명 | | 4377–4391 |
| listDocuments | 본문 없이 메타데이터를 선택적으로 포함 | 설명, 인자 설명 includeMetadata | | 4377–4388 |
| listDocuments | 메타데이터를 끄면 ID만 반환한다는 예 | 뺌 | 코드와 다름. created_at도 반환 | 4379–4387 |
| listDocuments | 삭제 전 확인 | 설명 | | 4372–4391 |
| listDocuments | 대규모 처리 성능, 주기적 감사, 정리 계획 권고 | 뺌 | 일반론 | 4372–4391 |
| syncDocumentFromFile | 서버에서 파일을 읽어 호출 모델의 문맥을 거치지 않음 | 설명, 인자 설명 path | | 3464–3468, 3631–3646 |
| syncDocumentFromFile | 삭제·저장·분할·임베딩·연결을 한 번에 처리 | 설명. 전체 동기화에서 문서 재생성 | | 3526–3568, 3578–3616, 3626–3646 |
| syncDocumentFromFile | 매번 삭제하고 전체 재생성 | 뺌 | 코드와 다름. content_hash가 같고 조각이 있으면 교체를 건너뛰며 metadata·entityNames·chunkParams 변경을 반영하지 않는다. 설명에 명시 | 3450–3454, 3481–3525 |
| syncDocumentFromFile | 변경 없는 문서의 벡터 보충 | 설명. 이 호출에서 조각을 유지하고 누락 벡터만 복구하거나 대기열에 넣는다. 임베딩이 꺼져 있으면 disabled | | 3500–3524 |
| syncDocumentFromFile | 기본은 파일 원문이며 content로 대체 가능 | 설명, 인자 설명 content | | 3464–3468, 3588–3591 |
| syncDocumentFromFile | 파일 또는 대체 본문에 여러 줄 정규식 적용. 실패하는 패턴 거부 | 인자 설명 excludePattern | | 465–479, 3464–3468 |
| syncDocumentFromFile | 제외한 뒤 해시·바이트 수·조각 계산 | 인자 설명 excludePattern | | 3464–3475, 3526–3533 |
| syncDocumentFromFile | 대상 문서 ID와 메타데이터, updated 기록 | 인자 설명 documentId, metadata. 저장 시 source 기본값은 경로, updated 기본값은 오늘이다. 둘 다 호출자가 지정할 수 있고 content_hash는 서버가 덮어쓴다 | | 3471–3478, 3588–3591 |
| syncDocumentFromFile | 자동 이름 매칭과 entityNames로 명시적 연결 | 설명, 인자 설명 entityNames. 기존 엔티티의 이름이 등장하는 조각에만 명시적으로 연결 | | 3614–3616, 3629–3646, 4174–4198 |
| syncDocumentFromFile | 연결 수가 0이면 항상 경고 | 뺌 | 코드와 다름. 전체 동기화에서 비어 있지 않은 entityNames를 넘기면 실제 연결이 0건이어도 경고가 생략된다. 빈 배열은 경고를 막지 않는다. 인자 설명에 명시 | 3452–3453, 3495–3498, 3614–3619, 3641–3644 |
| syncDocumentFromFile | maxTokens 설정과 overlap 제한 | 인자 설명 chunkParams. overlap을 생략하거나 0으로 주지 않으면 호출 실패 | | 3398–3405, 3450–3452 |
| syncDocumentFromFile | 응답에 조각 본문 없이 바이트·조각·임베딩·연결 수 제공 | 설명 | | 3495–3498, 3631–3646 |
| syncDocumentFromFile | 응답에 다섯 필드만 있음 | 뺌 | 코드와 다름. skipped, reason, embedding_status, 재사용 수 등도 가능 | 3495–3524, 3631–3646 |
| syncDocumentFromFile | 특정 프로젝트 경로·위키 문구, 비용 우위 주장 | 뺌 | 일반론 | 3434–3449 |

## 그래프 조회와 삭제

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| readGraph | 모든 엔티티와 관찰 반환 | 설명. 이름·유형·활성 관찰로 한정 | | 2272–2279, projection.ts 7–18 |
| readGraph | 엔티티 메타데이터 포함 | 뺌 | 코드와 다름. metadata 열을 읽지 않는다 | 2272–2279 |
| readGraph | 모든 관계의 방향과 유형 반환 | 설명 | | 2280–2294 |
| readGraph | 큰 응답을 피하려면 부분 검색 | 설명. search_nodes와 open_nodes를 실제 이름으로 수정 | | 2451–2455, 2624–2657 |
| readGraph | 전체 백업으로 사용 | 뺌 | 코드와 다름. 이력·문서·메타데이터가 빠진다. 설명에서 exportGraph 안내 | 2269–2295, 4394–4459 |
| readGraph | 캐시, 시각화, 정기 점검 권고 | 뺌 | 일반론 | 2269–2295 |
| searchNodes | 자연어로 정확한 이름을 몰라도 의미 검색 | 설명, 인자 설명 query | | 2451–2455, 2477–2493, 2515–2534 |
| searchNodes | 생성 전 유사 엔티티 검색, 이름을 알면 openNodes 사용 | 설명 | | 2451–2455, 2624–2639 |
| searchNodes | 기존 엔티티는 embedAllEntities 선행 필수 | 뺌 | 코드와 다름. 벡터가 없으면 FTS가 보충하거나 대신 검색한다 | 2466–2470, 2528–2531, 2555–2567 |
| searchNodes | 모든 일치 항목에 유사도 제공 | 뺌 | 코드와 다름. 벡터 결과에만 similarity가 있다. 설명에서 구분 | 2548–2553, 2597–2602 |
| searchNodes | 관찰과 결과들 사이의 관계 반환 | 설명 | | 2548–2553, 2572–2576, 2605–2622 |
| searchNodes | 결과 상한 | 인자 설명 limit | | 2534, 2562–2566, 2594–2596 |
| searchNodes | 생성 시각의 양 끝 포함 ISO 8601 범위 | 인자 설명 since, until. 저장된 문자열과 비교 | | 2536–2546, 2590–2595 |
| searchNodes | 키워드보다 항상 우수하다는 주장과 폭넓은 검색 권고 | 뺌 | 일반론 | 2451–2470 |
| openNodes | 이름을 정확히 지정. 불확실하면 먼저 검색 | 인자 설명 names, 설명 searchNodes | | 2624–2639 |
| openNodes | 지정한 여러 엔티티의 유형과 관찰 반환 | 설명. 활성 관찰만 | | 2632–2639, projection.ts 7–18 |
| openNodes | 지정한 엔티티들 사이의 관계만 반환 | 설명 | | 2641–2657 |
| openNodes | 검색보다 정확하다는 평가와 묶음 조회 권고 | 뺌 | 일반론 | 2624–2657 |
| getNeighbors | 하나 이상의 시작점에서 연결된 엔티티 탐색 | 설명, 인자 설명 entityNames | | 2297–2316, 2325–2329 |
| getNeighbors | 양방향 다단계 순회 | 설명 | | 2330–2336 |
| getNeighbors | 깊이 1~5로 제한 | 인자 설명 depth | | 2314, 6018–6023 |
| getNeighbors | 특정 유형만 따라감 | 인자 설명 relationType | | 2320–2323, 2336–2337, 2406–2411 |
| getNeighbors | 경로 내 순환 방지 | 설명 | | 2338–2340 |
| getNeighbors | 엔티티와 관계의 깊이 제공 | 설명 | | 2378–2391, 2420–2426 |
| getNeighbors | 시작점에서 발견한 최소 깊이 경로 제공 | 설명. 발견된 경로 중 최단으로 한정 | | 2341–2344, 2430–2445 |
| getNeighbors | 큰 그래프는 낮은 깊이에서 시작 | 바꿈 | 기본이 이미 1이다. 관찰 전부가 실려 깊이 1에서도 커진다고 적고 relationType·시작점 수로 좁히게 안내 | 2325–2391 |
| getNeighbors | 재귀 CTE를 사용해 빠르다는 평가와 영향 분석 예 | 뺌 | 일반론. 구현 방식은 호출 조건이 아니다 | 2325–2344 |
| deleteEntities | 정확한 이름으로 여러 항목 영구 삭제 | 설명, 인자 설명 entityNames | | 1963–1991, 2045–2050 |
| deleteEntities | 관련 관계와 연결 제거. 이웃이 고립될 수 있음 | 설명. 관찰 이력과 벡터, 그래프 조각도 명시 | | 1997–2049, schema.ts 11–47 |
| deleteEntities | 삭제 전 이름 확인과 백업 | 설명 searchNodes | | 1963–1991, 2451–2455 |
| deleteEntities | 일괄 삭제의 안전성을 암시 | 뺌 | 코드와 다름. 개별 실패를 기록하고 계속하므로 설명에서 openNodes 재확인 안내 | 2054–2065, 6000–6002 |
| deleteEntities | 소량 처리·보관·정기 정리 권고 | 뺌 | 일반론 | 1963–2069 |
| deleteRelations | 정확한 방향과 유형으로 일괄 삭제 | 설명, 인자 설명 relations, from, to, relationType | | 2181–2208 |
| deleteRelations | 관계 삭제는 영구적 | 설명. 관계 조각과 벡터 삭제도 명시 | | 2194–2208, projection.ts 45–59 |
| deleteRelations | 엔티티는 보존되며 고립될 수 있음 | 설명 | | 2194–2208 |
| deleteRelations | 삭제 전 관계를 확인 | 설명 openNodes | | 2641–2657 |
| deleteRelations | 유형 재구성·사유 기록·사후 테스트 권고 | 뺌 | 일반론 | 2181–2209 |
| deleteObservations | 지정한 관찰을 삭제 | 뺌 | 코드와 다름. 사용을 중단하도록 안내하는 호환 도구로 활성 판을 철회한다. 설명에서 retractObservation 안내 | 2075–2087, 2156–2159, README.md 51, 556 |
| deleteObservations | 엔티티와 다른 관찰 유지 | 설명. 이력도 유지 | | 2151–2178, lifecycle.ts 218–225 |
| deleteObservations | 엔티티별로 날짜를 포함한 저장 본문 전체를 정확히 일치시킴 | 인자 설명 deletions, entityName, observations | | 2119–2136 |
| deleteObservations | 중복 관찰을 제거할 수 있다는 예 | 뺌 | 코드와 다름. 한 항목이라도 같은 엔티티의 활성 판 둘 이상과 일치하면 아무것도 바꾸지 않고 전체 거부. 일치하지 않으면 무시. 설명에 명시 | 2127–2146 |
| deleteObservations | 맥락 유지와 정리 우선순위, 사유 문서화 | 뺌 | 일반론 | 2111–2178 |

## 내보내기와 가져오기

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| exportGraph | importGraph에 전달할 JSON 반환 | 설명 | | 4444–4462, 6067–6073 |
| exportGraph | 엔티티의 관찰과 메타데이터 포함 | 설명 | | 4399–4408 |
| exportGraph | 관계와 신뢰도 포함 | 설명 | | 4410–4420 |
| exportGraph | 문서 본문과 메타데이터 포함 | 설명 | | 4422–4429 |
| exportGraph | 내보낸 시각과 항목별 수 포함 | 설명 | | 4452–4459 |
| exportGraph | 벡터 제외, 가져온 뒤 임베딩 필요 | 설명 | | 4444–4459, 4785–4788 |
| exportGraph | 전체 저장소의 완전한 백업 | 뺌 | 코드와 다름. 관찰 이력은 포함하지만 검색 조각과 벡터는 빠진다 | 4434–4459 |
| exportGraph | 정기 백업·버전 관리·공유 권고 | 뺌 | 일반론 | 4394–4459 |
| importGraph | 전체 또는 일부 덤프 복원 | 설명, 인자 설명 data | | 4462–4489, 4550–4622 |
| importGraph | merge 기본값 true. 기존 엔티티·관계 행은 무시하고 새 행만 삽입 | 인자 설명 merge | | 4550–4596, 6069–6073 |
| importGraph | 중복된 엔티티 행은 건너뜀 | 인자 설명 merge에 예외 명시. observation_roots가 없으면 기존 엔티티에도 entities[].observations를 중복 제거 없이 새 활성 판으로 추가한다 | | 4550–4571, 4633–4634, 4740–4758, lifecycle.ts 52–67 |
| importGraph | 병합하면 기존 데이터가 모두 유지됨 | 뺌 | 코드와 다름. 같은 ID의 문서와 기존 검색 조각은 교체 대상이다 | 4599–4622, migrations/migrations.ts 98 |
| importGraph | merge가 false이면 모든 데이터 삭제 | 뺌 | 코드와 다름. 그래프·이력·문서와 파생 색인을 지우며 DB 설정까지 초기화하지 않는다. 인자 설명에 범위 명시 | 4509–4541 |
| importGraph | 교체 모드는 충돌하지 않음 | 뺌 | 코드와 다름. 지우기 전에 이름과 ID, 관계 충돌을 검사한다 | 4498–4510 |
| importGraph | 두 모드 모두 같은 ID의 문서는 덮어씀 | 인자 설명 merge. 기존 조각·벡터·엔티티 연결과 인용 근거 조각도 삭제 | | 4509–4541, 4599–4622, 4759, migrations/migrations.ts 98, 120 |
| importGraph | 엔티티 행의 ID, 이름, 유형, 관찰, 메타데이터, 생성 시각 | 인자 설명 data.entities | | 4550–4572, 4740–4758 |
| importGraph | 관계 행의 ID, 양 끝 ID, 유형, 신뢰도, 메타데이터, 생성 시각 | 인자 설명 data.relations | | 4575–4596 |
| importGraph | 문서 행의 ID, 본문, 메타데이터, 생성 시각 | 인자 설명 data.documents | | 4599–4622 |
| importGraph | 관계 양쪽과 이력 소유자의 원래 ID와 이름 필요 | 설명 | | 5898–5952, 6069–6073 |
| importGraph | 참조하는 root와 판 행을 함께 제공 | 설명 | | 5910–5952 |
| importGraph | v13 이력·출처·이벤트 복원에 네 배열 사용 | 인자 설명 data 및 하위 네 배열. root 배열 필요 | | 4634–4749 |
| importGraph | 내보내기 메타데이터는 무시 | 인자 설명 data.metadata | | 4462–4465, 4550–4622 |
| importGraph | 가져온 수와 건너뛴 수 반환 | 설명 | | 4488–4492, 4783–4788 |
| importGraph | 교체 전에 백업 | 인자 설명 merge | | 4509–4541 |
| importGraph | 내보낸 엔티티 벡터가 없어 가져온 뒤 embedAllEntities 실행 | 설명 | | 2956–2982, 4785–4788 |
| importGraph | 복원한 문서는 다시 색인해야 함 | 설명. DB에 복원한 문서마다 그 ID로 chunkDocument를 부른 뒤 embedChunks를 실행한다 | | 4599–4622, 3681–3692, 3751–3798 |
| importGraph | 첫 축약본은 syncDocumentFromFile로 재색인하도록 안내 | 뺌 | 코드와 다름. 디스크에서 다시 읽으면 파일이 없을 때 실패하고 파일 내용이 다르면 복원한 본문을 덮어쓸 수 있다. 설명에 경고 | 3464–3468, 3481–3525, 3578–3591 |
| importGraph | 버전 간 이전·초기 구축 등 용도별 예 | 뺌 | 일반론 | 4462–4489 |

## 그래프 분석

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| getGraphMetrics | SQLite에서 메모리로 읽은 관계 그래프의 중심성 계산 | 설명. 무방향으로 처리 | | 5535–5562, 5571–5575 |
| getGraphMetrics | 연결이 많은 노드를 찾는 degree | 설명, 인자 설명 metrics | | 5582–5585 |
| getGraphMetrics | 집단을 잇는 노드를 찾는 betweenness | 설명, 인자 설명 metrics | | 5585–5588 |
| getGraphMetrics | 다른 노드에 가까운 노드를 찾는 closeness | 설명, 인자 설명 metrics | | 5588–5591 |
| getGraphMetrics | 연결된 노드의 영향력을 반영하는 pagerank | 설명, 인자 설명 metrics | | 5591–5594 |
| getGraphMetrics | 점수를 모두 0~1로 정규화한다는 보장 | 뺌 | 코드와 다름. 라이브러리 값을 그대로 사용하며 별도 범위 보정이 없다 | 5579–5594, 5608–5632 |
| getGraphMetrics | 지표를 생략하면 네 가지 모두 계산 | 인자 설명 metrics | | 5579–5594 |
| getGraphMetrics | 이름을 주면 해당 엔티티만, 없거나 비면 지표별 상위 결과 | 인자 설명 entityNames | | 5602–5632 |
| getGraphMetrics | 상위 결과 수만 limit으로 제한 | 인자 설명 limit | | 5617–5632 |
| getGraphMetrics | 점수 조합에 따른 해석, 비용과 주기적 분석 권고 | 뺌 | 일반론 | 5579–5632 |
| detectCommunities | Louvain으로 관계에 따른 군집 탐지 | 설명 | | 5535–5562, 5635–5645 |
| detectCommunities | 해상도를 높이면 작은 군집을 더 많이 찾는 경향 | 인자 설명 resolution. 개수는 보장하지 않음 | | 5643–5645, 6086–6094 |
| detectCommunities | 모든 엔티티의 소속과 구성원 반환 | 설명 | | 5646–5677 |
| detectCommunities | 군집에 이름을 붙여 반환 | 뺌 | 코드와 다름. 크기순 번호를 붙이고 구성원 이름과 유형을 제공 | 5679–5685 |
| detectCommunities | 군집별 크기와 모듈성 제공 | 설명 | | 5679–5688, 5698–5705 |
| detectCommunities | 모듈성은 항상 0~1 | 뺌 | 코드와 다름. 계산 결과를 반올림할 뿐 범위를 제한하지 않는다 | 5687–5688, 5698–5703 |
| detectCommunities | 군집 간 관계를 식별해 제공 | 뺌 | 코드와 다름. 개별 간선 목록 없이 개수만 반환한다. 설명에 명시 | 5690–5705 |
| detectCommunities | 주제 해석, 고립 판단, 재구성·시계열 비교 권고 | 뺌 | 일반론 | 5665–5705 |
| analyzeGraphStructure | 단순 집계와 구분되는 연결 구조 분석 | 설명. 집계는 getKnowledgeGraphStats로 안내 | | 5452–5474, 5708–5719 |
| analyzeGraphStructure | 실제 간선과 가능한 간선의 비율인 밀도 | 설명 density | | 5716–5719 |
| analyzeGraphStructure | 연결 성분의 수·크기와 고립 노드 탐지 | 설명 | | 5723–5754, 5784–5790 |
| analyzeGraphStructure | 평균 군집 계수 | 설명 | | 5761–5779, 5796–5798 |
| analyzeGraphStructure | 차수 분포의 최솟값·최댓값·평균·중앙값 | 설명 degree statistics | | 5722–5733, 5790–5796 |
| analyzeGraphStructure | 관계 유형별 수 | 설명 | | 5755–5760, 5797–5798 |
| analyzeGraphStructure | 지름 반환 | 뺌 | 코드와 다름. 반환 필드가 없다 | 5780–5799 |
| analyzeGraphStructure | 병목이나 구조적 문제를 자동 판정 | 뺌 | 코드와 다름. 각종 수치와 고립 노드를 제공하며 진단 판정은 없다 | 5780–5799 |
| analyzeGraphStructure | 상대 비용, 주기와 변경 전후 비교, 조직 해석 권고 | 뺌 | 일반론 | 5708–5799 |

## 마이그레이션

| 도구 | 옛 사실 | 남긴 곳 | 뺀 까닭 | 코드 좌표 |
|---|---|---|---|---|
| getMigrationStatus | 현재 스키마 판과 각 마이그레이션 적용 상태 조회 | 설명. 조회 자체는 읽기 전용 | | 5803–5823, migrations/migration-manager.ts 38–45, 136–151 |
| getMigrationStatus | 대기 건수 제공 | 설명 | | 5813–5821 |
| getMigrationStatus | 실행 전 조회로 적용 예정 항목을 미리 알 수 있음 | 뺌 | 코드와 다름. DB를 여는 과정에서 먼저 적용할 수 있다. 설명에 예외 명시 | 553–581, 609–628, 1200–1217 |
| getMigrationStatus | 문제 해결과 판 확인을 위한 사용 예 | 뺌 | 일반론 | 5803–5823 |
| runMigrations | 대기 중인 변경을 판 순서대로 DB에 적용 | 설명 | | 1200–1217, migrations/migration-manager.ts 47–79 |
| runMigrations | 트랜잭션 안에서 실행하며 실패 시 자동 취소 | 설명. 전체 묶음에 적용 | | migrations/migration-manager.ts 64–91, backup/preflight.ts 63–80 |
| runMigrations | 적용 수와 세부 목록, 새 판 반환 | 설명 | | migrations/migration-manager.ts 55–60, 79–91 |
| runMigrations | 설치·갱신·문제 해결 시점과 예시 응답 | 뺌 | 일반론 | 1200–1217 |
| rollbackMigration | 낮은 목표 판까지 역순으로 되돌림 | 설명, 인자 설명 targetVersion | | 5826–5851, migrations/migration-manager.ts 94–109 |
| rollbackMigration | 현재 판보다 낮아야만 호출 가능 | 뺌 | 코드와 다름. 같거나 높으면 0건 반환 | 5835–5845 |
| rollbackMigration | 역연산을 지원하는 단계만 가능 | 설명 | | migrations/migration-manager.ts 108–111 |
| rollbackMigration | 전체 롤백이 원자적이라는 표현 | 뺌 | 코드와 다름. 단계별로 커밋하므로 일부만 되돌린 상태가 남을 수 있다. 설명에 명시 | migrations/migration-manager.ts 108–131 |
| rollbackMigration | 데이터 손실 위험 | 설명. v13 이력 삭제와 v14 조각 경계 미복원 명시 | | 5860–5870, migrations/migrations.ts 817–823, 845–847 |
| rollbackMigration | 되돌린 수, 세부 목록, 현재 판 반환 | 설명 | | 5851–5872 |
| rollbackMigration | 호환성 확인·운영 주의·테스트 용도별 예 | 뺌 | 일반론 | 5826–5872 |

## 목록과 계약을 읽을 때 주의할 점

- 기준 버전의 배열은 UTF-8로 99,841 B였다. 계약의 배경 수치 92 KB와 다르므로 판정은 C3의 직렬화 식을 따른다. `index.ts` 5889–5893에서 같은 배열을 반환한다.
- `tools/tool-registry.ts`의 `zodTypeToJsonSchema`는 선택·기본값 래퍼에 붙은 설명을 놓치고 안쪽 필드명으로 문구를 만들었다. 이제 명시된 설명만 내보내고, 래퍼에 명시한 문구가 있으면 그 문구를 쓴다. C2는 설명을 제외한 직렬화 결과를 비교한다. C5는 고정본에서 이름이 있는 인자 117곳과 별도 설명이 있던 배열 원소·선택지 5곳을 따라가며 설명 누락을 검사한다.
- `correctObservation`, `retractObservation`, `purgeObservation`의 `old_text`에는 의도한 줄에서 알고 있는 말을 쓴다. 조회한 줄을 그대로 베끼면 엉뚱한 판 ID와 그 본문이 서로 일치해 검사를 통과하고 그 줄이 바뀔 수 있다. 세 인자 설명 모두 이 이유를 담았다(`lifecycle.ts` 101–149, 169, 218과 `index.ts` 1932).
- `correctObservation`은 `replaced`, `retractObservation`은 `content`로 확인한다. `purgeObservation`은 삭제한 본문을 응답에서 제외하므로 같은 확인을 할 수 없다. 삭제 전에 대상을 확인해야 한다(1823–1849, 1874–1882, 1908–1955).
- `getObservationHistory`는 옛 판을 골라 조회하는 유일한 도구다. 전체 덤프와 교정 직후 응답에도 옛 본문이 있으므로 “여기서만 나온다”를 모든 반환 경로에 적용할 수는 없다(1848, 4434–4452).
- `syncDocumentFromFile`이 피하는 것은 호출 모델의 문맥이다. 서버의 임베딩 모델은 필요하면 본문 조각을 처리한다(3464–3468, 3550–3564). 변경 없는 문서에 대해서는 위 표의 예외가 적용된다.
