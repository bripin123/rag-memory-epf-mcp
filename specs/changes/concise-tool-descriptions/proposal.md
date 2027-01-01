# 도구 설명을 짧은 한 벌로 (계약 · 2027-01-01)

## 왜
`tools/list` 가 99.8 KB 다(38개 도구). AI 가 도구를 찾을 때마다 25~51 KB 를 읽어, 짧은 일 한 건 값의 약 17%가 여기에 들었다.
도구를 모두 남기고 설명만 줄인 대역(프록시)으로 시험했을 때 값이 줄고, 도구를 잘못 부른 일이 없었다.

## 규모 판정 (Scope Challenge)
- 이미 있는 것: 도구마다 짧은 `capability.description` 이 있으나 목록에는 긴 `description()` 만 나간다. 긴 글을 읽는 다른 소비자는 `getToolDocumentation`(엔진 안에서 부르는 곳 없음)뿐이다.
- 가장 작은 변경: 긴 `description()` 을 짧은 글 한 벌로 바꾼다. 환경변수 스위치와 두 벌 글은 만들지 않는다(둘이 어긋난다).
- 하지 않는 것: 도구 수·이름·인자·반환·DB 를 바꾸지 않는다. 도구를 숨기지 않는다.

## 계약
- C1 도구 38개, 이름, 순서, `annotations` 가 그대로다.
- C2 `inputSchema` 에서 `description` 칸을 뺀 나머지(type·required·enum·default·anyOf·minimum·format·pattern·additionalProperties·optional …)가 바꾸기 전과 글자까지 같다. 바꾸기 전 판을 고정 파일(fixture)로 떠서 대조한다.
- C3 `JSON.stringify(getAllMCPTools())` 의 UTF-8 크기가 32,600 B 아래이고(처음 32,000 B · 아래 「배포 전 보충」에서 사실 다섯을 더하며 올림), 도구 하나의 `description` 은 900 B 아래다.
- C4 행동을 바꾸는 사실은 남는다. 도구 설명이나 그 인자 설명 가운데 한 곳에 한 번. 아래 「꼭 남길 사실」은 시험이 하나씩 확인한다.
- C5 뜻 없는 인자 설명(`<이름> parameter`, `<이름> item object`, `Array of <이름>`)은 목록에 나가지 않는다. 그 칸은 뺀다. 지금 `.describe()` 가 있는 칸은 뜻을 잃지 않는다.
- C6 설명은 영어 평문이다. XML 꼴 꼬리표·`(!important!)`·별표 강조·「언제 쓰나」 목록·같은 뜻의 예시 여러 개를 쓰지 않는다. 예시는 인자 모양만으로 알기 어려운 도구에 하나만.
- C7 지금 통과하는 시험이 모두 통과한다. 설명 문구를 보는 시험(`chunk-params-validation`·`search-graph-default`·`observation-old-text`·`scope-validation`)의 요구는 그대로 지킨다. 시험을 약하게 고치지 않는다.
- C8 틀린 말을 새로 만들지 않는다. 짧은 글의 사실은 코드에서 확인한 것만 쓴다. 옛 설명이 코드와 다르면 코드에 맞추고 `FACTS.md` 에 적는다.

## 꼭 남길 사실 (시험으로 확인)
- createEntities: 이미 있는 이름은 어떻게 되나(코드 확인), 만들기 전에 searchNodes.
- createRelations: 없는 끝 entity 를 자동으로 만든다(코드 확인), 방향 from → to.
- addObservations: entity 가 있어야 함 · 바꾸지 않고 더하기만 함(틀린 줄은 correctObservation) · 같은 글 + 새 sources = 근거만 더하고 그 자리 null · `[YYYY-MM-DD]` 를 앞에 붙임(이미 있으면 안 붙임, 날짜는 `RAG_MEMORY_CALENDAR_TZ`).
- correctObservation·retractObservation·purgeObservation: `old_text`·`whole_line` 의 뜻, active 만(고치기·거두기), 답의 `replaced`/`content` 로 맞는 줄인지 확인, purge 는 되돌릴 수 없고 그 뒤 판까지 지우며 대개는 retract 가 맞다.
- getObservationHistory: 옛 판은 여기서만 나온다 · 고르는 칸은 정확히 하나 · 큰 답은 status·contains·limit 로 줄인다.
- deleteObservations: 더 쓰지 않는 길이고 실제로는 거두기(retract)다(코드와 README 확인 · 옛 설명에는 없음).
- hybridSearch: 기본은 그래프 끔(opt-in) · 켜면 후보를 더하지 않고 순서만 바꾼다 · relevance_score 는 순위 점수라 호출끼리 비교하지 못한다 · limit 은 찾는 깊이이기도 하다 · 미리보기는 근거가 아니니 getDetailedContext 로 원문을 연다.
- searchNodes: 뜻으로 entity 를 찾는다 · relations 도 준다. openNodes: 정확한 이름. getNeighbors: 연결된 것을 찾는 길.
- getDetailedContext: chunkId 로 원문 · 관계 조각이면 evidence_status 를 본다(코드 확인).
- storeDocument: 같은 id 는 덮는다 · 자르기·임베딩은 하지 않는다. chunkDocument: 먼저 저장돼 있어야 함 · 옛 조각을 바꾼다 · overlap 은 폐기(0 또는 생략). embedChunks: 자른 뒤.
- syncDocumentFromFile: 파일은 서버가 읽고 모델을 거치지 않는다 · 지우고 다시 만든다 · 다섯 단계를 한 번에.
- deleteDocuments·deleteEntities·deleteRelations·importGraph·rollbackMigration: 되돌릴 수 없거나 무엇이 함께 지워지나(코드 확인).
- exportGraph: 벡터는 들어 있지 않다. getMigrationStatus 는 읽기만, runMigrations 는 DB 를 바꾼다.
- getKnowledgeGraphStats: 엔진 판·model_state·coverage 의 missing 을 준다.

## 시험 순서
먼저 `test/tool-descriptions.test.mjs` 를 쓰고 지금 코드에서 **실패하는 것을 본다**(C3·C5·C6 이 실패, C1·C2 는 통과). 그다음 글을 바꾼다. `package.json` 의 `verify:engine` 에 이 시험을 더한다.
변이 확인 = 꼭 남길 사실 하나를 지우면 시험이 실패하고, 인자 하나를 지우면 C2 가 실패한다.

## 하지 않을 것
판 번호·README 릴리스 글·태그·push·npm publish 는 하지 않는다. `main` 과 다른 worktree 를 건드리지 않는다.

## 배포 전 보충 (옛 설명에도 없던 사실 다섯 · 임시 DB 에서 실제로 확인)
- getNeighbors: 찾은 entity 마다 active 관찰을 모두 싣고 크기 한도가 없다. 이웃 40개 × 관찰 10줄이 깊이 1에서 106,895자, relationType 으로 좁히면 8,166자. 기본 깊이가 이미 1이라 「얕게 시작」 안내는 뺐다.
- syncDocumentFromFile: 클라이언트가 시간 초과로 끊겨도 서버는 끝낼 수 있다. 끝난 뒤 같은 호출은 unchanged 로 건너뛴다.
- syncDocumentFromFile: 전체 재색인 때 다시 넘기지 않은 사용자 metadata 는 없어진다.
- createRelations: endpoint_embedding_status 가 n/a 면 이미 있던 끝점이고, 다른 값이면 새로 만들어진 것이다(이름 오타를 여기서 안다).
- exportGraph: 전체 덤프가 MCP 클라이언트의 한도를 넘을 수 있다.
