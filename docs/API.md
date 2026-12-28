# API 계약 — BFF가 클라(Tauri)에 노출하는 `/v1`

## Top5 수평 8방향 미리보기 2026-10-21

기존 일반 후보와 동적 `pose-previews`의 `/poster` URL에 `variant=rough-yaw8-v1`을 추가하면, BFF가 저장된 후보별 `render_camera`에서 가장 가까운 45도 방향을 고릅니다. 중간값은 증가 방향으로 선택하며 원본 검색·내보내기 카메라는 보존합니다. 임의 query `view`는 저장된 선택과 불일치하면 409입니다. legacy 카메라는 검증된 변환이 없으면 정면 참고로 둡니다.

자산은 기존 S3 라이브러리를 로드한 추론 서버에서 읽습니다. BFF는 source·scope·served yaw·native azimuth·모델·revision·이미지 SHA를 검증합니다. 두 poster route 모두 기존 소유권·원본 SHA·범위·응답 전후 후보 검사를 유지합니다. 새 S3 prefix 직접 조회와 IAM 변경은 포함하지 않습니다.

새 응답 헤더: `X-Standin-Poster-Variant`, `X-Standin-Poster-Yaw`, `X-Standin-Poster-Fallback`, `X-Standin-Poster-Requested-Yaw`, `X-Standin-Poster-Camera-Source`, `X-Standin-Projection-Matches-Search`. CORS expose에도 추가했습니다. camera source는 `fixed_117`, `semantic_preview`, `unavailable`입니다. 없으면 requested yaw=`none`, served yaw=0, fallback=`camera_unavailable`입니다. 투영 일치 헤더는 항상 false입니다.

variant 없는 요청은 기존 PNG 계약입니다. opt-in 응답은 승인된 native 512 JPEG 또는 동일 source·scope의 검증된 기존 정면 PNG입니다. 자산 누락 시 사유를 기록하며 손상을 다른 그림으로 숨기지 않습니다. 상세 자산/좌표 규칙은 Standin-server의 `docs/ROUGH_YAW8_PREVIEWS.md`를 참조합니다. 회귀는 `src/poster-yaw.test.ts` 및 기존 poster/presentation/CORS 테스트에 포함합니다.



## 머리·어깨~머리 기본 미리보기 일시 중단 (2026-10-21)

추가 실험 전까지 `BASIC_CLOSEUP_PREVIEW_ENABLED=false`로 아래 기본 모델 연결을 끈다.
신규 응답·과거 작업 결과 GET 모두 `basic_model.preview`를 제공하지 않고 저장된 stale preview도
응답에서 제거한다. DB의 원본 계획·후보·기존 권한은 변경하지 않는다. 클라이언트 수정·재설치 없이
새 결과 조회부터 적용하며, 이미 열려 있는 화면은 결과를 다시 조회해야 한다.
공유 template API와 일반 포즈·체형·반신·수동 범위 크롭은 유지한다.
추론 서버의 기본 모델 자동 분기도 별도 PR로 끈다. 미완성 수동 기본 모델 저장 기능은 포함하지 않는다.

## 기본 클로즈업 미리보기 연결 (로컬 구현, 2026-10-21)

정상 `dynamic-pose-presentation-v1`의 `route=basic_model`, `status=basic_reference`,
`search_status=ok`, `basic_model.status=planned`이고 후보/오류가 없을 때만
`basic_model.preview`를 응답에 추가한다. 과거 작업의 결과 GET도 같은 순수 변환을
적용하며 DB·원본 판단·권한은 변경하지 않는다. 현재 resolved 범위가 계획 범위와
같은 `head` 또는 `shoulder_head`여야 한다. 수동 범위 변경 시 stale preview를 제거한다.

```json
{"version":"basic-closeup-preview-v1","template_url":"/v1/pose-candidates/default-body-template/shoulder_head","scope":"shoulder_head","pose":"neutral","preview_only":true}
```

기존 인증된 template API와 Converter `crop_meshes`로 미리 잘라 둔 승인 기본 모델을
재사용한다. 표시 시점의 추가 추론/검색/생성/Converter 호출은 없다. 계획의
`preview_status=not_requested`를 준비 완료로 바꾸지 않는다. 앱이 메시를 검증·렌더한
뒤 이미지 준비를 표시한다. 고개 방향·기울기·선택 체형·손 적용 또는 검색 성공을
의미하지 않는다. 후보 추가와 선택·refine·export 권한 변경은 없다.

로컬 시각 검증: 빌드 후 `BASIC_CLOSEUP_TEMPLATE_DIR=/approved/human-templates node
tools/basic-closeup-fixture.mjs`로 loopback fixture를 실행한다. 서버의 기존 자산과
계약을 사용하지만 합성 Job이며 실제 설치 앱/클라우드 배포 검증을 대신하지 않는다.
main 기반 로컬 재검증: 타입 검사 통과, 전체 테스트 701개 통과/2개 기존 skip/실패 0.
기본 계획의 과거 결과 조회 보완·범위 변경 시 무효화·권한 유지 테스트를 포함한다.

## native 파츠 v4 장면 보정과 최종 확인 (2026-10-30)

`POST /v1/analysis/jobs/:jobId/scene`의 `auto-correct-v4`는 서버 #153의
`refine-v4-parts-http-v1` / `refine-v4-parts.1`에 연결합니다. 기존 `/scene/plan`·`build`의
장면 계약 문자열은 native 실행 증거로 사용하지 않습니다. 기존 `{persons}` 및
`original-selection`은 원선택 저장이며 자동 보정 실패 후 모드를 자동 전환하지 않습니다.
현재 통합 FBX 저장 중지·기본 flags·기존 인물별 저장 정책은 유지합니다.

Job capability의 `autoCorrectV4.readiness=configuration_only`, `configured`는 설정 상태입니다.
`available=false`, `parts_discovery_required`/`explicit_intent_required`로 실행 가능 상태와
구분합니다. 새 인증 endpoint **`GET /v1/analysis/jobs/:jobId/scene/parts`**는 소유 completed job에서
실제 private `GET /parts/capabilities`를 확인하고, 지원 동작·카탈로그·정확한 설명과
명시적 검수 요구를 반환합니다. worker 미배포/구버전/disabled는 실패하며 준비 완료로 만들지 않습니다.

클라이언트 변경이 필요합니다. prepare/preview/confirm에 동일한 `parts`(계약/엔진 버전,
카탈로그 SHA, 인물별 명시적으로 확인한 intent와 operation)를 전달합니다. 수정할 인물의 현재
검수한 **full FBX**를 원본 그대로 `POST /parts/refine`에 보내며, 서버가 반환한 자산만
장면 조립에 사용합니다. 반신 등 잘린 자산은 미지원이며 원본 BVH로 재생성하지 않습니다.
기존 `refineAllowed=false`, 피부·저장 정책은 바꾸지 않고, 기존 보호된 자산 소유권/후보/
체형/손/범위/검수 검증과 서버의 버전 있는 명시적 파츠 계약을 함께 통과해야 합니다.

원래 저장된 VLM 상세 설명과 검색 문장은 소유권·현재 선택 동의 범위에서 원문 그대로 전달하며,
후속 사용자 지시와 구분합니다. 미보관 원문은 null, 표현 한도 초과는 명시적 실패입니다.
원래 분석 저장 한도 이전의 전체 raw VLM 텍스트 복원은 보장하지 않습니다. BFF의 자연어 좌우
추정·IK·관계값 생성은 없습니다. 서버 계약은 자동 이미지 기반 파츠 선택을 제공하지 않습니다.

준비 응답 `parts`와 manifest의 `artifact.parts`는 실제 버전/실행 여부/요청 ID·SHA/context SHA/
현재·native 결과 SHA/적용 부위·저장 검증을 제공합니다. `applied`와 `retained`를 구분하며
`retained`는 입력 현재 FBX와 바이트가 같아야 합니다. 점수 상승은 반환하지 않습니다.
최종 조립 SHA에 `reviewKey`/`scene-review-v1`/15분 만료/카메라를 결합하고, 별도 PNG는 저장된
최종 FBX를 렌더합니다. 새 preview/save 요청도 동일한 persons/parts/검수 SHA가 필요합니다.
다운로드는 동일 바이트만 반환하며 엔진/BVH를 다시 실행하지 않습니다.

입력·설명·지시·체형·손·범위·선택·카탈로그·버전 변경 시 검수/캐시를 무효화합니다.
서버 typed 오류와 HTTP 상태를 allowlist하고, `details.stage`, `jobId`, `retryable`,
복구 행동·연산 지속 가능 여부를 제공합니다. HTTP 취소 `SCENE_CANCELLED`와 제한 시간
`SCENE_TIMEOUT`을 구분하며 worker 중지나 자동 재시도를 보장하지 않습니다.

정확한 [요청/응답·상태·클라이언트 UI 계약](scene-save-contract.md)과
[서버 의존성·원문 보존 한계·검증 경계](scene-refinement-v4.md)를 참고하세요.
서버 #153은 확인 시 미병합·미배포였으며 실제 staging 앱의 팔/다리 적용·다운로드·FBX 재열기와
새 점수는 미검증입니다. 이 변경은 운영 변경·배포·병합을 수행하지 않습니다.

## 선택 품질 검토 동의 (2026-10-19)

기본 설치 인증과 품질 검토 참여를 분리한다. 기본 동의 버전(`BETA_CONSENT_VERSION`)과
설치 자격증명은 유지하고, 선택 동의는 별도 버전 `2026-10-19`로 관리한다.

- `POST /v1/installations`의 선택 필드 `qualityConsent`와
  `PUT /v1/installations/current/quality-consent` 요청은 아래 형식이다.
  설치 등록에서 필드를 생략한 구 앱과 기존 설치는 **미동의**로 처리한다.
- `GET /v1/installations/current/quality-consent`는 현재 상태를 반환한다.
  GET/PUT에는 설치 인증 헤더가 필요하며 응답은 `Cache-Control: no-store`다.

```json
{ "version": "2026-10-19", "personalData": true, "contentLicense": true }
```

등록 응답의 `qualityConsent`와 GET/PUT 응답에는 위 필드에 `consentId`, `grantedAt`이
추가된다. 두 허용값이 모두 true일 때만 서버가 동의 ID와 시각을 발급한다. 하나라도
false이면 두 값은 null이다. 동일한 값의 재시도는 기존 동의 ID를 유지한다.
지원하지 않는 버전이나 boolean이 아닌 값은 `400 INVALID_INPUT`이다.

- 동의 후 생성한 Job에 그 시점의 동의 ID를 기록한다. 이전 Job은 소급 편입하지 않는다.
- `POST /v1/events/batch` 최상위와 피드백 요청에 `qualityConsentId`를 보낸다.
  현재 동의 ID 및 Job의 동의 ID가 일치해야 저장한다. 구 앱·누락·철회·과거 동의의
  오프라인 이벤트는 저장하지 않는다. 배치 응답의 기존 `duplicates` 수에는 이 제외 건도 포함된다.
- 품질 동의가 없어도 분석, 후보 확정, 내보내기와 기본 작업 이력은 이용할 수 있다.
  내보내기에 필요한 `confirmed_selections`는 기본 처리이며 품질 이벤트와 별개다.
- 철회는 설치 인증을 유지하고, 품질 전용 이벤트·피드백·평가 필드와 모든 이전 Job의
  검토 권한을 제거한다. 90일이 지난 Job도 이 트랜잭션에서 삭제한다. 남은 기본 작업은
  최초 90일 범위에서만 유지한다. 재동의하면 새 동의 ID로 이후 Job만 검토한다.
- 최소 동의 증빙은 문서 버전·두 허용값·시각·설치 ID의 해시만 별도 보관하고,
  동의 종료 후 365일에 정리한다. 이미지·원문·장치 토큰을 포함하지 않는다.

관리자 목록·갤러리·통계·공백 관측은 `quality_review_*` 뷰를 통해 현재 동의와
Job의 동의 ID가 일치하는 행만 읽는다. Job 상세·원본·조정본·변환 다운로드는
처리 전후에 권한을 다시 확인한다. 원본·파생 파일은 90일, 연결 평가정보는 최대
365일이며 철회 시 더 일찍 제외한다. 관리자 파일 URL은 매번 관리자 인증을 요구하는
프록시 경로이고 독립적으로 유효한 S3 서명 URL을 발급하지 않는다.

배포 순서와 검증 범위는 [선택 동의 배포 점검](OPTIONAL_QUALITY_CONSENT.md)을 따른다.

## 러프 장면 FBX 저장 (로컬 검증, 기본 꺼짐)

`SCENE_EXPORT_ENABLED=true`이고 FBX Converter가 설정되어 있으면 이미지 작업 결과에
`capabilities.sceneExport=true`를 노출합니다. 구 서버·문장 검색은 기존 저장 흐름을 유지합니다.

`POST /v1/analysis/jobs/:jobId/scene`에는 설치 인증과 아래 JSON을 보냅니다.

```json
{"persons":[{"personIndex":0,"candidateId":"pick","exportPath":"/v1/pose-candidates/pose/framed?jobId=job&personIndex=0&candidateId=pick&format=fbx&reviewKey=...","sha256":"<확인한 최종 FBX SHA256>"}]}
```

1~8명을 한 FBX로 합칩니다. 인물 위치·크기 관측은 소유 작업의 box/COCO17만 사용하고,
클라이언트 좌표를 받지 않습니다. exportPath는 해당 후보의 로컬 framed/export 경로만
허용하며 외부 URL을 요청하지 않습니다. 기존 저장 핸들러를 인증 헤더로 내부 호출해
소유권·확정·현재 체형·손·범위·검수 키를 합성 전후에 다시 검증합니다. FBX SHA가 바뀌면
409 `SCENE_SOURCE_CHANGED`, 러프 관측이 없으면 409 `SCENE_OBSERVATION_MISSING`입니다.
내부 Converter의 `rough-layout-v1` 입력·출력 SHA와 인원 수가 일치해야 응답합니다.
응답은 binary FBX이며 `X-Standin-Artifact-SHA256`, `X-Standin-Person-Count`,
`X-Standin-Scene-Version`을 웹뷰에 노출합니다. 장면 합성 실패를 개별 저장으로 바꾸지 않습니다.

**CSP에서 원본 화면 구도를 그대로 유지하는 기능은 아직 완료되지 않았습니다.**
T001·p0718 실제 import에서 CSP가 FBX 카메라를 따르지 않고 장면을 다시 중앙·크기 맞춤했습니다.
상대 world 배치는 파일에 남지만 CSP 화면의 절대 위치·크기를 보장하지 않습니다.
따라서 flag 기본값은 false이며, 배포·기본 활성화 및 CSP 구도 완료 판정은 보류합니다.
로컬 검증은 실제 BFF 합성 핸들러→HTTP Converter→Blender→FBX 재import 및 CSP import를
사용했고, 소유 작업·검수 다운로드 인증은 fixture였습니다. 운영 DB·설치 앱 E2E는 별도입니다.

## 작가 수동 선택·검수·저장 (2026-10-19)

검색 품질 판정과 작가의 수동 저장 권한은 별개입니다. 공개·비공개 자산의 pose ID와 SHA가
일치하는 라이브러리 원본·실제 미러·근접·기하·구도 참고 및 직접 자연어 검색 후보는
`candidates`에 `manualExportAllowed=true`, `presentationKind`, `sourceBvhSha256`로 노출합니다.
`releaseAllowed=false`, `actualMeshValidated=false`, `refineAllowed=false`와 기존 검색/생성 오류는
그대로 유지합니다. 검색 실패를 통과로 기록하거나 자동 적용·보정 권한을 늘리지 않습니다.

작가는 후보를 선택하고 기존 `PUT /analysis/jobs/:id/selections`로 확정한 뒤,
`/:pose/framed?format=preview|model`에서 실제 체형·수치·손·출력 범위를 확인합니다.
확인 응답의 `X-Standin-Review-Key`를 같은 설정의 `format=fbx` 요청에 보내야 저장됩니다.
`X-Standin-Artifact-SHA256`는 쌍으로 만든 최종 FBX 해시이고,
`X-Standin-Preview-Artifact-SHA256`는 PNG/GLB 바이트 해시입니다. 원본 BVH 및 체형 SHA도
응답에 제공합니다. 기본 카드 이미지는 최종 파일 검수의 대체물이 아닙니다.

수동 후보의 원본 BVH 저장도 확정 선택이 필요하며, `/export?format=fbx`는
`MANUAL_REVIEW_REQUIRED`로 최종 framed 검수를 요구합니다. `MANUAL_SELECTION_REQUIRED`는
확정 선택이 없는 경우입니다. 원본/체형/손/scope/revision/runtime/카메라/소유권/격리 상태가
바뀌면 이전 검수 키를 거절합니다. 원본과 미러는 각각 실제 등록 BVH 바이트를 사용합니다.

기존 검수 전용 작업은 소유자가 다시 열 때 job 행 잠금 아래 비공개 자산과 공개 행을 검증하고
후보 행·JSON을 함께 보강합니다. 재분석·VLM 호출이 필요하지 않습니다. 구형 semantic 후보 ID가
presentation ID로 정리되면 직접 다시 선택·확정해야 하며 원래 검색·손·범위 설정은 보존합니다.
등록 BVH/해시 바인딩이 없는 구형 dynamic 결과와 inline 생성 실패 후보는 이 권한을 받지 않습니다.
자세한 경계와 검증은 [MANUAL_POSE_EXPORT.md](MANUAL_POSE_EXPORT.md)를 따릅니다.

## 동적 검색 조회 전용 후보 (2026-10-17)

`candidatesByPerson[].routedSearch`는 route/status/reason, 근접·구도 참고 개수, 별도 생성 검수 상태,
기본 인체 여부를 보존합니다. `candidates[].source=dynamic|semantic`인 후보는 `rankScore`를 가지며
기하 `distance`로 변환하지 않습니다. `lookupAllowed=true`, `refineAllowed=false`,
`releaseAllowed=false`, `actualMeshValidated=false`, `reviewRequired=true`, `bvhAvailable=false`입니다.
`searchCamera`는 검색 카메라 메타데이터이며 기존 정렬 렌더 camera 계약과 구별합니다.

`GET /v1/pose-candidates/:id/lookup-thumbnail?jobId=...&personIndex=...&candidateId=...`는
소유권·후보 ID·포즈를 검증한 정면 참고 이미지를 제공합니다. 검색 시점의 정렬 렌더라고 표시하지 않습니다.
해당 후보의 refine은 409 `CANDIDATE_REFINE_FORBIDDEN`, BVH/FBX/framed FBX 저장은
409 `CANDIDATE_RELEASE_FORBIDDEN`으로 거부합니다. 구형 무해시 dynamic 결과에는 이 차단을 유지합니다. 버전이 확인된 presentation과 직접 자연어 검색의 수동 저장 계약은 위 절을 따릅니다.
상세는 [동적 검색 연결](ROUTED_SEARCH_INTEGRATION.md)을 참조합니다.

## 빠른 후보 카드 (2026-10-08)

카메라가 지정된 후보에는 기존 `thumbnailUrl`(정확한 각도의 느린 렌더)과 함께
`quickThumbnailUrl`(이미 준비된 라이브러리 JPEG)을 제공합니다. 후보 카드에서는 빠른
이미지를 먼저 사용하고, 저장 전 확인 화면은 최종 모델/FBX 계약을 그대로 사용합니다.
JPEG는 검색 시점의 근사 시점이며 선택한 체형이나 정밀 카메라를 보장하지 않습니다.
응답에 이미지가 없는 구 번들은 `quickThumbnailUrl`을 생략합니다.

## 모델 미리보기와 FBX 재사용 (2026-10-08)

- `capabilities.modelPreview`는 정상 Converter의 모델 exporter revision 및 체형 SHA를
  확인했을 때만 true다. 구 Converter/BFF/앱은 기존 PNG 경로를 유지한다.
- 선택 refine POST의 선택 필드 `deferPreview: true`는 추론에 `render_thumbnail:false`를
  전달한다. 후보 소유권·관측 정책·결과 저장은 그대로이고 `thumbnailUrl`은 null일 수 있다.
- 기존 `/v1/pose-candidates/:id/framed`의 `format=model`은 최종 범위/체형/각도가 적용된
  정적 GLB (`model/gltf-binary`)를 반환한다. 소유권·확정 후보·현재 범위 검사를 모두 적용한다.
- 동일 URL의 `format=fbx&previewType=model`은 모델 준비 때 만든 **동일 FBX 바이트**를
  재사용한다. `format=preview` 및 기존 FBX 호출은 기존 PNG+FBX 경로다.
- `format=model&useLibraryModel=true`는 서버에 저장된 결과가 원본·전신이고 후보 각도가
  확인될 때만 사전 생성 `posed-mesh-v1`을 반환하고 FBX 준비를 시작한다. 앱은 후보의
  회전을 한 번 적용한다. 실제 리파인 결과가 있거나 캐시/체형 해시가 맞지 않으면 최종
  `framed-mesh-v1`으로 처리한다. 사전 생성 응답에는 최종 FBX 해시 헤더를 붙이지 않는다.
- 모델에서 확인한 `expectedBvhSha256`, `expectedCharacterSha256`, 선택적
  `expectedModelRevision`을 저장 요청에 싣는다. 실제 소스/체형/exporter가 바뀌면 변환 전에
  `409 PREVIEW_CHANGED`로 거절한다. 사전 생성 모델은 최종 exporter revision을 고정하지 않는다.
- 캐시는 소유자, job, 인물, 후보, 실제 BVH SHA, 체형, 출력 범위, 각도, 모델 exporter revision,
  체형 SHA로 구분한다. PNG/model 캐시는 분리되고 동일 진행 요청은 합쳐진다.
  프로세스별 128 MiB/10분/최대 16개 진행 요청이며, 캐시 적중 시에도 접근 권한을 재검사한다.
  재시작·다른 BFF 인스턴스·퇴출 뒤에는 다시 변환할 수 있다. 공유 영구 캐시는 후속 범위다.

> 이 서버가 **클라이언트에 제공하는** 계약. 스키마 소스는 `src/types.ts`.
> 이 서버가 **호출하는** 도원 추론 계약은 `Standin-server/docs/API_CONTRACT.md`.
> 기본 주소: `http://localhost:8080` (env `PORT`).

## 원칙

- 시간은 ISO 8601, ID는 string.
- 오류는 **봉투 형식**으로 통일(§오류). `requestId`는 서버가 부여.
- 분석은 **Job 기반**(제출→폴링). 동기 추론을 BFF가 감싼다.
- **인증**: `/v1/auth/*`·`/healthz`·`POST /v1/installations`는 공개. `/v1/users/*`는 JWT, `/v1/analysis/*`·`/v1/pose-candidates/*`·`/v1/events/*`는 동의된 설치 인증이 필수다.

## 설치 인증과 동의

`POST /v1/installations`에 현재 동의 버전과 최소 환경정보를 보내면 서버가 `installationId`와 한 번만 노출하는 `deviceToken`을 발급한다. 이후 보호 API에는 두 헤더를 보낸다.

```http
X-Installation-Id: inst_...
X-Device-Token: ...
```

서버에는 토큰 SHA-256 해시만 저장한다. 현재 동의 버전은 `BETA_CONSENT_VERSION`이며 불일치 시 `CONSENT_REQUIRED`, 자격증명 누락 시 `INSTALLATION_REQUIRED`로 거부한다.

발급은 공개 엔드포인트라 **IP 단위 속도 제한**이 걸린다(기본 1시간 5회). 초과하면 `429 RATE_LIMITED`가 나가므로, 클라는 발급을 재시도 루프로 돌리지 말고 받은 자격증명을 안전 저장소에 보관해 재사용한다.

`DELETE /v1/installations/current/data`는 전용 S3 prefix, 작업·파생 데이터(조정본 대장 포함)·이벤트·선택·피드백, 이 설치를 연 관리자 열람 기록, 주간 쿼터 카운터와 설치 레코드를 삭제한다. 진행 중인 작업도 지운다. 워커가 결과를 쓰는 중이면 그 쓰기가 끝난 뒤 지우고, 이미 지운 작업에는 결과를 쓰지 않는다. 지우는 테이블 목록은 `src/retention.ts` 하나이며 작업 삭제·365일 보관 만료도 같은 목록을 쓴다. 응답은 `{ "deleted": true, "backupExpiryDays": 7 }`이다.

---

## 오류 형식

```json
{
  "error": {
    "code": "INVALID_INPUT",
    "message": "file(멀티파트 이미지)이 필요합니다.",
    "details": null,
    "requestId": "req_..."
  }
}
```

클라는 `message`를 직접 표시하지 않고 `code`를 사용자 메시지로 매핑한다.
주요 코드: `INVALID_INPUT`/`PROVIDER_UNAVAILABLE`/`OAUTH_STATE_MISMATCH`/`EMAIL_REQUIRED`(400) · `UNAUTHENTICATED`/`INVALID_TOKEN`/`INVALID_CREDENTIALS`(401) · `EMAIL_NOT_VERIFIED`(403) · `NOT_FOUND`(404) · `NOT_READY`/`EMAIL_TAKEN`/`JOB_IN_PROGRESS`(409) · `PAYLOAD_TOO_LARGE`(413) · `WEEKLY_QUOTA_EXCEEDED`/`GLOBAL_QUOTA_EXCEEDED`(429) · `NOT_IMPLEMENTED`(501) · `OAUTH_FAILED`(502) · `STORAGE_UNAVAILABLE`(503) · `INFERENCE_FAILED`/`ANALYSIS_UNAVAILABLE`(Job status=failed).

### 사용량 제한 (`429`)

오픈베타는 로그인 없이 설치 단위로 쓰므로 서버가 사용량을 강제한다. 한도를 넘으면 `429`와 함께
**언제 다시 쓸 수 있는지**를 `details`와 `Retry-After` 헤더로 준다. 클라는 원인과 다음 사용 가능
시점을 함께 표시한다.

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 41230
```

```json
{
  "error": {
    "code": "WEEKLY_QUOTA_EXCEEDED",
    "message": "이번 주에 사용할 수 있는 분석 횟수를 모두 사용했습니다.",
    "details": {
      "retryAfterSeconds": 213000,
      "limit": 100,
      "retryAt": "2026-08-24T00:00:00.000+09:00"
    },
    "requestId": "req_..."
  }
}
```

| code                    | 의미                              | `details`                                     |
| ----------------------- | --------------------------------- | --------------------------------------------- |
| `WEEKLY_QUOTA_EXCEEDED` | 설치별 **주간** 분석 한도 초과    | `retryAfterSeconds`, `limit`, `retryAt`       |
| `GLOBAL_QUOTA_EXCEEDED` | 서비스 전체 일일 분석 한도 초과   | `retryAfterSeconds`, `retryAt`                |
| `RATE_LIMITED`          | 짧은 시간에 요청이 몰림(IP 단위)  | `retryAfterSeconds`, `limit`, `windowSeconds` |
| `CONCURRENCY_LIMIT`     | 같은 설치에 진행 중인 분석이 있음 | `retryAfterSeconds`, `limit`                  |

설치별 한도는 **주 단위**이고 **KST 월요일 자정**에 리셋된다. 하루 단위로 끊으면 "작업하는 날에
몰아서 여러 컷"이라는 실제 사용 방식을 막는다 — 같은 총량이라도 창이 넓으면 그 리듬을 막지 않는다.
전체 상한(`GLOBAL_QUOTA_EXCEEDED`)은 비용 방어용이라 여전히 일 단위(KST 자정)다.
`retryAt`은 항상 `+09:00` 표기이며, 리셋이 여러 날 뒤일 수 있으므로 클라는 "내일"로 단정하지 않는다.
한도값은 서버 환경변수로 조정되므로 클라가 숫자를 하드코딩하지 않고 `details.limit`을 그대로 보여준다.

**쿼터를 적용하지 않는 설치.** 개발자 단말은 `QUOTA_EXEMPT_INSTALLATIONS`(콤마 구분)에 설치 ID를
넣어 제외한다. 자기 한도에 막힌 개발자는 정작 한도를 확인해야 할 때 확인하지 못한다. 설치 ID는
앱 설정 화면에 표시된다. 제외되는 것은 **주간 한도·전체 상한·동시 분석**이고, IP burst
(`RATE_LIMITED`)는 그대로 적용된다 — 그건 인증 이전 단계라 헤더 값만으로 우회를 열어 줄 수 없다.

**환불되는 실패.** 쿼터는 "우리가 한 일"에 매기는 값이라, 분석이 아예 수행되지 않은 실패는
소비한 1회를 되돌린다 — 입력 저장 실패(`INPUT_STORAGE_FAILED`)와 상류 VLM 혼잡
(`ANALYSIS_UNAVAILABLE`)이다. 추론이 실제로 돌다가 늦어지거나(`ANALYSIS_TIMEOUT`) 거절한
경우(`INFERENCE_FAILED`)는 환불하지 않는다.

`RATE_LIMITED`는 IP 단위 burst 제한이며 `POST /v1/installations`와 `POST /v1/analysis/jobs`에
걸린다. 주간 쿼터와는 별개 카운터라, 남은 횟수가 있어도 잠깐 몰리면 나올 수 있다.
공용망·NAT에서는 같은 IP를 여러 사용자가 공유할 수 있으므로 "잠시 후 다시 시도"로 안내한다.
서버는 IP 원문을 저장하지 않고 해시 버킷만 센다.

`CONCURRENCY_LIMIT`은 같은 설치가 분석을 동시에 여러 개 돌리지 못하게 막는다(기본 1개).
중복 클릭이 대부분이므로 진행 중인 Job의 완료를 기다렸다가 다시 시도하면 된다.

### 서비스 일시 중단 (`503 SERVICE_PAUSED`)

운영자가 분석을 즉시 중단한 상태다(비용·장애 대응). 사용자 잘못이 아니므로 `429`와 구분한다.
재시도 시각을 줄 수 없으므로 `Retry-After`가 없다 — 클라는 "지금은 분석을 이용할 수 없습니다"
계열로 안내하고 자동 재시도 루프를 돌리지 않는다.

---

## GET /healthz

```json
{ "ok": true, "inference": true }
```

`inference`는 도원 추론 서버 연결 여부. 인증 불필요.

---

## POST /v1/analysis/jobs 🔒

컷 이미지 업로드 → Job 생성. **즉시 `jobId` 반환**하고 추론은 백그라운드로 수행. (인증 필요)

요청: `multipart/form-data`

| 필드              | 필수 | 설명                                                                                            |
| ----------------- | :--: | ----------------------------------------------------------------------------------------------- |
| `file`            |  ✅  | PNG/JPEG/WEBP 러프 콘티 이미지, 최대 20MB. MIME·파일 시그니처·헤더의 실제 픽셀 크기를 검증한다. |
| `source`          |  ✅  | `capture \| file \| clipboard`                                                                  |
| `width`, `height` |  —   | 원본 픽셀 크기(참고값). 서버가 헤더에서 실제 크기를 읽으면 **그 값이 우선한다**                 |

응답 `202`:

```json
{ "jobId": "job_...", "status": "queued", "createdAt": "2026-07-16T..." }
```

### 업로드 방어

- **`413 PAYLOAD_TOO_LARGE`** — body가 20MB를 넘으면 `Content-Length` 단계에서 끊는다. 전체를 다 받은 뒤 거절하지 않는다. (`Content-Length`가 없거나 거짓이면 파싱 후 `400 INVALID_INPUT`으로 잡힌다.)
- MIME 값을 믿지 않고 **파일 시그니처**를 확인한다. 불일치는 `400 INVALID_INPUT`.
- 헤더에서 **실제 픽셀 크기**를 읽어 상한(기본 5천만 픽셀)을 넘으면 `400 INVALID_INPUT`. 파일 크기 상한만으로는 막을 수 없다 — 잘 압축된 20MB 이미지가 수십억 픽셀을 선언할 수 있고 그걸 펼치는 것은 추론 서버다.
- 클라가 보낸 `width`/`height`는 **참고값**이다. 헤더에서 읽어낸 값이 있으면 그 값을 기록한다.

사용량 한도를 넘으면 Job을 만들지 않고 `429`(`WEEKLY_QUOTA_EXCEEDED`·`GLOBAL_QUOTA_EXCEEDED`·
`CONCURRENCY_LIMIT`·`RATE_LIMITED`)를 반환한다 — 위 [사용량 제한](#사용량-제한-429) 참고.
운영자가 분석을 중단했으면 `503 SERVICE_PAUSED`다. 한도는 입력 검증을 통과한 요청만 소비하며,
입력 저장이 실패해 `503 STORAGE_UNAVAILABLE`이 나가면 소비한 쿼터를 돌려준다.

---

## GET /v1/analysis/jobs 🔒

작업 기록 목록. 최신순(`createdAt DESC`), 커서 페이지네이션.

| 쿼리     | 기본 | 설명                                                         |
| -------- | ---- | ------------------------------------------------------------ |
| `limit`  | 20   | 1~50 정수. 범위 밖은 클램프하지 않고 `400 INVALID_INPUT`.    |
| `cursor` | —    | 이전 응답의 `nextCursor`. 손상된 값은 `400 INVALID_INPUT`.   |
| `status` | —    | `queued \| running \| completed \| failed` 중 하나로 거른다. |

```json
{
  "items": [
    {
      "jobId": "job_...",
      "status": "completed",
      "createdAt": "...",
      "completedAt": "...",
      "errorCode": null,
      "source": "capture",
      "personCount": 2,
      "selectionCount": 2,
      "hasSelection": true,
      "thumbnailUrl": "/v1/pose-candidates/{poseId}/reference-thumbnail?revision=human-poster-v1",
      "inputAvailable": true,
      "inputWidth": 1920,
      "inputHeight": 1080
    }
  ],
  "nextCursor": "eyJ..."
}
```

`nextCursor`가 `null`이면 마지막 페이지다.

> ⚠ `thumbnailUrl`은 **입력 러프가 아니라 매칭된 포즈 후보**의 썸네일 경로다. 확정 선택한
> 후보를 우선 쓰고, 없으면 첫 인물의 1순위로 폴백한다. 후보가 없는 Job(실패 등)은 `null`.
> 기본 인체의 정면·전신 참고 PNG를 사용한다. 새 표현 URL과 `revision=human-poster-v1`로 구형 JPEG 캐시와 분리한다.
> `POSE_THUMBNAIL_REVISION`(기본값 `DEPLOYMENT_VERSION`)이 있으면 `assetRevision`도 URL에 붙는다.
> 원본/인체/이미지 해시를 확인한 정적 포스터만 반환하고 `private, no-store`를 적용한다. 누락·손상 시 404이며 구형 관절 그림으로 대체하지 않는다.
> 인증 헤더가 필요하므로 절대 URL이 아닌 상대 경로를 준다.

> ⚠ `inputAvailable`은 입력 원본이 S3에 남아 있는지다. **DB의 Job은 365일, S3 객체는
> lifecycle 90일**이라 그 사이 구간의 Job은 목록에 나오지만 원본은 제공되지 않는다.

> ⚠ 이 경로에는 IP 속도 제한이 없다(제한은 `POST /v1/analysis/jobs`에만 붙는다).
> 부하 상한은 `limit` 최대 50으로만 강제된다.

---

## DELETE /v1/analysis/jobs/{jobId} 🔒

기록에서 작업 하나를 지운다. Job 행과 파생 데이터(인물·후보·확정 선택·피드백·내보내기
기록·분석 이벤트·조정본 대장·관리자 열람 기록), 그리고 S3의 입력 원본과 조정본을 모두 지운다.

```json
{ "deleted": true }
```

- 진행 중(`queued`/`running`)이면 `409 JOB_IN_PROGRESS`. 삭제로 슬롯이 바로 비면 설치별 동시
  분석 한도가 무의미해진다.
- 남의 Job이거나 없는 Job이면 `404 NOT_FOUND`.
- DB를 먼저 커밋하고 S3 삭제는 best-effort다. S3가 실패해도 응답은 성공이며, 남는 것은
  lifecycle 90일이 어차피 지우는 고아 객체뿐이다.
- ⚠ `analytics_events`도 함께 지운다. `daily_analytics_aggregates`는 기동마다 과거 일자를
  **재계산**하므로, 개별 삭제는 지나간 날짜의 집계 수치를 소급해서 낮춘다.

계정(설치) 전체 삭제는 `DELETE /v1/installations/current/data`가 담당한다.

---

## GET /v1/analysis/jobs/{jobId}/selections 🔒

확정 선택 조회. `PUT .../selections`의 짝이며, 작업 기록 상세가 이전 선택을 화면에
되살릴 때 쓴다.

```json
{
  "selections": [
    {
      "personIndex": 0,
      "candidateId": "pose-1::front",
      "rank": 1,
      "confirmedAt": "..."
    }
  ]
}
```

상태 폴링(`GET /{jobId}`)에 얹지 않은 이유는 그 경로가 분석 중 750ms마다 불리는
hot path이기 때문이다.

---

## GET /v1/analysis/jobs/{jobId}

상태 폴링.

```json
{
  "jobId": "job_...",
  "status": "queued | running | completed | failed",
  "createdAt": "...",
  "updatedAt": "...",
  "error": null
}
```

> ⚠ 동기 추론을 감싸므로 세분 단계(`detecting`/`skeleton`/…)는 제공하지 않는다. Phase 0은 4-상태만.

`error`(status=`failed`)에는 `INFERENCE_FAILED`, `ANALYSIS_TIMEOUT`, `ANALYSIS_UNAVAILABLE`, `INPUT_STORAGE_FAILED`, `ABANDONED`가 들어간다.
추론이 상한 시간(`ANALYSIS_TIMEOUT_MS`, 기본 180초)에 도달하면 재정렬 전에 받은 후보로 작업을 완료한다. 선택할 후보가 없으면 `ANALYSIS_TIMEOUT`으로 실패한다.
`ANALYSIS_UNAVAILABLE`은 상류 VLM 혼잡 또는 구 서버/미지원 본문의 `503`이다.
Standin-server #86의 `503 detail.code=VLM_UNAVAILABLE`은 `detail.reason`을 아래처럼
기존 `error` 문자열에 구분 저장한다. 작업 기록의 `errorCode`에도 같은 값이 내려간다.

| 추론 `reason` | Job `error` / 기록 `errorCode` | 앱 안내 |
|---|---|---|
| `rate_limited` | `ANALYSIS_RATE_LIMITED` | AI 요청 한도에 일시 도달, 잠시 기다린 뒤 재시도 |
| `daily_quota_exhausted` | `ANALYSIS_DAILY_QUOTA_EXHAUSTED` | AI 제공 서비스의 일일 한도 소진, 즉시 재시도 버튼 없음 |
| `upstream_unavailable` | `ANALYSIS_UNAVAILABLE` | 혼잡/일시 이용 불가, 잠시 후 재시도 |
| `timeout` | `ANALYSIS_UPSTREAM_TIMEOUT` | AI 응답 시간 초과, 잠시 후 재시도 |
| `upstream_error` | `ANALYSIS_UPSTREAM_ERROR` | AI 서비스 일시 오류, 잠시 후 재시도 |

일일 한도는 사용자 설치의 주간 한도와 다르며 초기화 시각을 추정하지 않는다.
제공자 원문/메시지는 노출하지 않는다. 비 JSON·누락·미지원 reason은 기존
`ANALYSIS_UNAVAILABLE`로 유지한다. HTTP 503의 기존 환급 결과는 모든 세부 코드에 보존한다.
BFF 자체의 `ANALYSIS_TIMEOUT`과 400/500 등의 분류·환급은 바뀌지 않는다.
이번 변경은 DB 구조와 재시도 실행 정책을 변경하지 않는다. 정확한 `retry_after_seconds`
영속화·카운트다운은 포함하지 않으며 숫자 대기 시간을 임의로 표시하지 않는다.
배포는 새 코드를 해석하는 클라이언트를 먼저 배포한 뒤 BFF를 배포한다. 구 클라이언트는
새 코드를 일반 실패로 표시할 수 있다. 과거 저장된 실패 사유는 소급 재분류하지 않는다.

기존 `ANALYSIS_UNAVAILABLE`은
**같은 이미지로 잠시 후 다시 시도하면 되는 상태**이므로, 클라는 "다른 이미지로 다시 시도"가 아니라 "잠시 후 다시 시도"를 안내한다.
`ABANDONED`는 배포·태스크 교체로 실행 중이던 Job이 유실된 경우다 — 러너가 아직 프로세스 내
fire-and-forget이라 생길 수 있고, 서버가 주기적으로 정리해 무응답 대신 명시적 실패로 만든다.
클라는 "다시 시도"를 안내하면 된다.

---

## GET /v1/analysis/jobs/{jobId}/result

완료 시 결과. 미완료면 `409 NOT_READY`.

`inputUrl`은 입력 원본의 presigned GET URL(900초)이다. 작업 기록 상세가 원본 미리보기에
쓴다. 키가 없거나 버킷이 설정되지 않았으면 `null`이고, 그때는 `inputUrlExpiresInSeconds`도
`null`이다. **S3 lifecycle이 90일**이라 그보다 오래된 Job은 `null`이 되며, 화면은 "보관
기간이 지났다"로 안내한다.

```json
{
  "jobId": "job_...",
  "inputUrl": "https://... | null",
  "inputUrlExpiresInSeconds": 900,
  "image": { "width": 1280, "height": 720 },
  "inferenceMetadata": {
    "deploymentVersion": "git-sha",
    "vlmProvider": "gemini",
    "vlmModel": "gemini-2.5-flash",
    "poseBackend": "rtmlib",
    "poseModelVersion": "runtime-default",
    "poseLibraryVersion": "lib-20261002-91b57d0f",
    "featureVersion": 1,
    "vlmPromptVersion": "p1-scope",
    "poseLibrarySha256": "91b57d0f…"
  },
  "candidatesByPerson": [
    {
      "personIndex": 0,
      "box": [120, 80, 360, 720],
      "tags": {
        "shot": "full_half",
        "action": "standing",
        "view": "front",
        "relationship": "solo"
      },
      "skeleton": {
        "schemaVersion": "coco17-v1",
        "keypoints": [[1, 2]],
        "scores": [0.9]
      },
      "confidence": "high",
      "skeletonState": "valid",
      "skeletonSource": "full_image",
      "coverageClass": "full",
      "fallbackMode": "none",
      "refineAllowed": true,
      "refinableLimbs": ["left_arm"],
      "candidateCount": 1,
      "candidateShortfallReason": "UPSTREAM_FEWER_THAN_REQUESTED",
      "candidates": [
        {
          "id": "stand_solo::front",
          "poseId": "stand_solo",
          "rank": 1,
          "view": "front",
          "tags": ["full_half", "standing", "solo", "front"],
          "matchLevel": "high",
          "bvhAvailable": true,
          "distance": 0.168,
          "rerankScore": 0.91
        }
      ]
    }
  ],
  "notes": [],
  "capabilities": { "refine": false, "fbxExport": false }
}
```

`inferenceMetadata.vlmPromptVersion`(답한 VLM 프롬프트)과 `poseLibrarySha256`(포즈 라이브러리 번들의 내용 해시)은 추론이 함께 보낼 때만 있다. 그 전에 저장된 결과에는 이 필드가 없다.

### 인물별 출력 범위 설정 (1단계)

`candidatesByPerson[].outputScope`:
`{ selection: "auto", detected: "half", detectionSource: "vlm_person", resolved: "half", resolutionSource: "auto" }`.

- 범위: `full`(전신), `half`(반신), `bust`(흉상), `head`(두상). 선택값에는 `auto`도 허용.
- `detected: null`은 판별 불가/구 응답. `auto`는 이 경우 전신으로 폴백하며 `resolutionSource: "fallback"`.
- 자동 판별과 사용자 선택은 독립적이다. 수동 선택 후 `auto`로 되돌리면 원래 판별을 다시 사용.
- `detectionSource`: `vlm_person | legacy_shot | unknown`; `resolutionSource`: `auto | user | fallback`.
- `PUT /v1/analysis/jobs/{jobId}/people/{personIndex}/output-scope`, body: `{ "selection": "half" }`.
  응답: `{ personIndex, outputScope }`. 설치 소유권 검사, 완료된 Job/실제 인물만 허용.
  잘못된 본문/번호 400, 다른 설치·없는 작업/인물 404, 미완료 409.
- Job의 `result_json`에 영속화. 후보 선택/refine과 독립적이며 GET result로 복원.
  행 잠금 트랜잭션으로 다른 인물의 동시 수정을 보존한다. 새 분석 Job은 자동부터 시작.
- `capabilities.outputScopeSelection: true`; `outputScopeCropping`은 converter 지원 상태에 따라 결정한다.
  현재 설정 저장 단계이며 검색, 미리보기, BVH/FBX 바이트는 바뀌지 않는다.
  export 쿼리에 범위를 붙이지 않는다. 실제 crop은 별도 converter 계약/버전 작업이다.
- 흉상/두상 조기 종료 응답에도 인물 메타데이터는 남는다. 후보 없음/검색 미지원은 그대로다.

### `matchLevel`

`person.confidence`가 **1급 기준**이다. `confidence != high`면 그 인물의 모든 후보가 `matchLevel=low`가 되고,
`high`일 때만 원시 `distance` 구간(≤0.25 high / ≤0.45 medium / 그 외 low)을 표시용 세부 등급으로 쓴다(`src/mapping.ts`).

거리만으로 판단하지 않는 이유: 구조 검사에서 마스킹된 관절이 많을수록 남은 관절끼리의 평균 거리가 **작아진다**.
즉 정보가 거의 없는 스켈레톤일수록 raw distance가 좋아 보인다. 서로 다른 `coverageClass`의 raw distance를
같은 절대 구간으로 비교하거나 정렬해서는 안 된다. `distance`/`rerankScore`는 개발자 진단용 원시값이다.

### 인물 품질 필드

| 필드             | 값                                                          | 의미                               |
| ---------------- | ----------------------------------------------------------- | ---------------------------------- |
| `confidence`     | `high` \| `low`                                             | 최종 인물 단위 신뢰도              |
| `skeletonState`  | `valid` \| `partial` \| `suspect` \| `missing` \| `invalid` | 구조 품질과 fallback 사유          |
| `skeletonSource` | `full_image` \| `crop_retry` \| `none`                      | crop 재추론으로 복구했는지         |
| `coverageClass`  | `full` \| `reduced` \| `sparse` \| `insufficient`           | 거리 임계값이 적용된 관측 범위     |
| `fallbackMode`   | `none` \| `soft` \| `hard`                                  | 아래 표 참고                       |
| `refineAllowed`  | boolean                                                     | 이 인물에 refine을 호출해도 되는가 |
| `refinableLimbs` | string[]                                                    | refine이 움직여도 되는 사지        |

`fallbackMode`는 `candidates.length == 0 → hard`, `길이 > 0 && confidence=low → soft`, 그 외 `none`이다.
**`soft`와 `hard`는 다른 상태다.** soft는 참고용 Top-5를 보여주되 refine을 금지하고, hard는 그 인물에 자동
후보가 없다는 뜻이다(다른 인물의 흐름은 계속 진행한다).

인물 순서는 추론 서버가 최종 `box.x1` 기준 왼쪽→오른쪽으로 고정한다. BFF와 클라이언트는 다시 정렬하지 않는다.

추론의 `raw_scores`·`quality_trace`는 진단 자료이므로 **이 응답에 나가지 않는다**. 서버측 컬럼에만 남는다.

신규 필드가 없는 구버전 추론 응답은 `confidence=low`, `refineAllowed=false`, `coverageClass=insufficient`로
안전하게 해석한다 — 순차 배포 창에서 저정보 결과가 낙관적으로 표시되지 않게 하기 위해서다.

### `capabilities.refine`

이 BFF가 refine을 노출하는가(`REFINE_FEATURE_ENABLED`). 추론 endpoint가 살아 있어도 이 값이 `false`면
클라이언트는 refine을 호출하지 않는다.

### `capabilities.fbxExport`

이 BFF가 FBX 저장을 노출하는가. `CONVERTER_BASE_URL`과 `FBX_EXPORT_ENABLED=true`가 **둘 다** 있어야
`true`다. converter는 추론 서버와 별개로 배포되므로 refine과 함께 켜지지 않는다 — 클라이언트가 자기
판단으로 `format=fbx`를 보내면 converter가 없는 배포에서 전건 실패한다. `false`면 저장 포맷 선택에서
FBX를 고를 수 없게 하고 BVH로 저장한다.

### `capabilities.characterSelection`

이 BFF가 export의 `characterId`를 존중하는가. `fbxExport`가 켜져 있고 **동시에** 기본 체형 말고 고를 수
있는 체형이 하나 이상 있을 때만 `true`다. 모델 목록(`GET /v1/models`)과 export 처리는 따로 배포될 수
있으므로 `fbxExport`와 따로 둔다 — 목록만 먼저 나가면 클라이언트가 고른 체형과 다른 FBX가 저장된다.
converter를 부르지 못하면 `false`다(없는 기능이라고 말하는 쪽이 안전하다).

⚠ `capabilities`는 이 Job이 아니라 **지금 서버**의 성질이다. 분석 시점에 굳어 있으면 작업 기록에서 다시
연 작업이 몇 주 전 배포 상태를 보게 되므로, `/result` 응답 직전에 조회 시점 값으로 덮어쓴다.

후보가 5개 미만이면 실제 개수만 반환하고 `candidateShortfallReason`을 기록한다. `id`는 작업에서 실제 노출된 후보를 유일하게 식별하며, `poseId`는 BVH 원본 포즈 식별자다.

---

## POST /v1/analysis/jobs/{jobId}/people/{personIndex}/refine 🔒

작가가 고른 후보 1개를 러프에 맞춰 미세조정한다. 요청 본문은 `candidateId` 하나뿐이다.

```json
{ "candidateId": "stand_solo::front" }
```

COCO-17 좌표와 안전정책(`refineAllowed`, `refinableLimbs`)은 **클라이언트가 보내지 않는다**. `/analyze` 때
BFF가 보관해 둔 값을 서버측에서 읽는다 — 클라이언트가 값을 되돌려 보내면 refine 금지를 우회할 수 있기 때문이다.

추론 refine v2.5부터는 여기에 **policy lineage**(`skeleton_state`·`coverage_class`·`slot_origin`·
`skeleton_source`·`lower_body_observed`)가 함께 전달된다. 추론의 `structural_refine_allowed`가 다섯 값을
전부 검사하고 하나라도 빠지면 fail-closed로 `skeleton_policy`를 돌려주는데, 그건 오류 응답이 아니라 정상
스킵이라 로그에도 지표에도 안 남는다 — 즉 **전달이 끊기면 refine이 아무 신호 없이 꺼진다.** 값은 전부
`/analyze` 때 `analysis_people`에 저장한 것이고, 없으면 지어내지 않고 `null` 그대로 보내 추론이 판단하게 둔다.

응답:

```json
{
  "jobId": "job_...",
  "personIndex": 0,
  "candidateId": "stand_solo::front",
  "refined": true,
  "reasonCode": "ok_partial",
  "adjustedLimbs": ["left_arm"],
  "exportUrl": "/v1/pose-candidates/stand_solo/export?jobId=job_...&personIndex=0&candidateId=stand_solo%3A%3Afront",
  "thumbnailUrl": "/v1/analysis/jobs/job_.../people/0/refine/thumbnail?candidateId=stand_solo%3A%3Afront"
}
```

**`refined: false`는 오류가 아니다.** 안전 게이트가 조정을 버리고 베이스를 유지한 정상 결과이며, HTTP는 200이다.
`reasonCode`는 추론의 사유(`entangled_set`, `no_gain`, `collision_gate` …)이거나 BFF가 붙인 스킵 사유다.

| `reasonCode`            | 의미                                                                       |
| ----------------------- | -------------------------------------------------------------------------- |
| `feature_disabled`      | BFF의 refine flag가 off. 추론을 호출하지 않았다                            |
| `skeleton_policy`       | 저신뢰 인물이라 refine 금지. 추론을 호출하지 않았다                        |
| `storage_unavailable`   | 조정본을 보관할 저장소가 없다                                              |
| `context_unavailable`   | 보관된 refine 입력이 없거나 17×2가 아니다                                  |
| `upstream_unavailable`  | 추론 timeout·5xx. 베이스로 전환                                            |
| `artifact_store_failed` | 조정은 됐지만 보관에 실패. **refined=true로 기록하지 않는다**              |
| `upstream_missing_bvh`  | `refined=true`인데 `bvh` 본문이 없거나 `null`. 계약 위반이라 베이스로 전환 |

추론이 돌려주는 사유에는 v2.5에서 `timeout`, `safety_gate`, `unchanged_geometry`, `low_observability`,
`no_solvable_joints`, `final_collision_gate`, `final_extension_gate`가 추가됐다. 전부 `refined=false` +
베이스 저장으로 수렴하므로 클라이언트 분기는 달라지지 않는다.

같은 `(jobId, personIndex, candidateId)`는 멱등이다 — 다시 호출해도 추론을 재호출하지 않고 저장된 결과를 돌려준다.

오류: 접근 권한 없는 job은 `404 NOT_FOUND`, 그 인물에게 노출되지 않은 후보는 `409 INVALID_SELECTION`.

### `thumbnailUrl`

저장 직전 확인 화면(클라 `ADR-010`)이 쓰는 미리보기 PNG 경로. 없으면 `null`이고, 그때 화면은 후보
썸네일로 폴백한다 — **그림이 없는 것은 오류가 아니다.**

`refined`와 독립이다. 추론은 `refined=false`일 때 실제로 저장될 **베이스 BVH**를 후보 썸네일과 같은
렌더러(`warm-mannequin-v1`)·같은 `view`로 그려 주므로, 확인 화면은 조정 여부와 무관하게 "저장될 것"의
그림을 얻는다. 반대로 조정에 성공했는데 그림만 없을 수도 있다.

BFF는 받은 PNG를 조정본 BVH와 **같은 prefix**(`installations/{id}/jobs/{jobId}/refined/{personIndex}/…`,
확장자만 `.png`)에 보관한다. 추론 서버는 PNG를 저장하지 않고 멱등 캐시가 추론 재호출을 막으므로,
보관하지 않으면 작업 기록에서 다시 열었을 때 그림이 사라진다.

계약에 어긋난 PNG(잘못된 시그니처·`media_type`·`encoding`, 1 MB 초과)는 보관하지 않고 버린다.
미리보기는 "이게 저장된다"고 주장하는 그림이라, 확신이 없으면 아무것도 보여주지 않는 편이 맞다.

## GET /v1/analysis/jobs/{jobId}/people/{personIndex}/refine/thumbnail?candidateId=… 🔒

위 `thumbnailUrl`이 가리키는 경로. `image/png`를 그대로 돌려준다.

POST와 **같은 두 단계 소유권 검사**를 거친다 — job이 이 installation의 것인지, 그리고 그 인물에게
실제로 노출된 후보인지. 미리보기도 사용자 입력에서 파생된 private artifact다.

보관된 그림이 없으면 `404 NOT_FOUND`다. 빈 200을 주면 클라이언트가 깨진 이미지를 그린다.

---

## 행동·선택·피드백

- `POST /v1/events/batch`: 최대 100개의 `eventId`, `sequence`, `occurredAt`, 이벤트명, `jobId`, 허용 속성을 받는다. `eventId`로 중복 제거한다.
- 허용 이벤트는 `src/analytics/store.ts`의 `CLIENT_EVENT_PROPERTIES`가 기준이다.
  - 흐름: `app_started`, `input_confirmed`, `results_viewed`, `candidate_selected`, `selection_confirmed`
  - 실패·이탈: `analysis_failed`, `rerun_requested`, `export_completed`, `export_failed`, `capture_failed`
  - 자동 업데이트: `update_check`, `update_installed`, `update_failed`
- ⚠ **허용 목록에 없는 이름이 배치에 하나라도 섞이면 배치 전체를 `400 INVALID_INPUT`으로 거절한다.** 클라이언트는 4xx를 영구 거절로 보고 그 배치를 버리므로, 같이 실린 정상 이벤트까지 사라진다. **클라이언트에 새 이벤트를 넣기 전에 이 목록을 먼저 배포한다.** 목록에 항목을 더하는 것은 구버전 클라이언트에 영향이 없다.
- `PUT /v1/analysis/jobs/{jobId}/selections`: `[{personIndex,candidateId}]`를 멱등 저장하며 해당 작업에서 노출된 후보인지 검증한다. 요청은 그 작업의 확정 집합을 **대체**한다 — 목록에 없는 인물(사용자가 내보내기를 끈 인물)의 이전 확정은 지운다.
- `POST /v1/analysis/jobs/{jobId}/feedback`: `good | person_missing | skeleton_wrong | candidates_irrelevant | export_problem | other`만 허용한다.

---

## POST /v1/analysis/jobs/{jobId}/rerun

🚧 Phase 2. `excludeCandidateIds`로 재검색. 현재 `501`.

---

## GET /v1/models 🔒

저장할 체형(모델) 목록. 클라이언트의 모델 화면과 선택 UI가 이것으로 그려진다
(Standin-client `docs/adr/ADR-013-model-selection.md`).

```json
{
  "characters": [
    {
      "characterId": "standin-master-v2",
      "displayName": "기본 남성",
      "gender": "male",
      "availability": "available",
      "source": "builtin",
      "isDefault": true,
      "rigProfile": "mixamo",
      "revision": "v2",
      "previewUrl": null,
      "description": "표준 남성 체형입니다."
    },
    {
      "characterId": "standin-female-v2-lbs",
      "displayName": "기본 여성",
      "gender": "female",
      "availability": "coming_soon",
      "source": "builtin",
      "isDefault": false,
      "rigProfile": null,
      "revision": null,
      "previewUrl": null,
      "description": "표준 여성 체형입니다."
    }
  ],
  "defaultCharacterId": "standin-master-v2"
}
```

**가용 여부는 converter가, 표현은 BFF가 정한다.** converter `GET /characters`는 artifact를 실제로
resolve 해 본 것만 돌려주므로 그것이 `availability`의 유일한 근거다. 반면 converter의 `display_name`은
"Standin Master V2" 같은 내부 코드명이고 성별·설명은 아예 없다 — 화면 문구를 Python 저장소에 넣을
이유가 없으므로 `src/characters/catalog.ts`가 소유한다.

⚠ **converter가 지금 못 만드는 체형도 목록에서 빼지 않고 `coming_soon`으로 내린다.** 빼 버리면
앱에는 "모델 선택이라는 기능이 없다"로 보인다. `coming_soon`으로 보내면 앱이 회색 "준비 중" 카드를
그려서, 기능은 있고 준비 중이라는 것이 드러난다. 반대로 converter에만 있고 우리 표에 없는 캐릭터도
코드명 그대로 내보낸다 — 등록된 줄도 모르는 것보다 낫다.

`previewUrl`은 아직 항상 `null`이다. 앱이 자기가 커밋한 이미지를 쓴다.

**`503 CONVERTER_UNAVAILABLE`**: converter가 꺼져 있거나(`FBX_EXPORT_ENABLED`·`CONVERTER_BASE_URL`)
도달할 수 없다. 빈 배열이 아니라 503인 이유는 빈 배열이 "모델이 하나도 없다"로 읽히기 때문이다.
클라이언트는 404·501·503을 "이 배포엔 이 기능이 없다"로 보고 자기 폴백 목록을 그린다.

`Cache-Control: public, max-age=300`.

---

## GET /v1/pose-candidates/{poseId}/export?jobId=...&personIndex=...&candidateId=...&format=bvh|fbx

작업에서 실제 노출된 후보인지 확인한 뒤 최종 포즈 파일을 반환한다. 요청·성공·실패를 서버에서 직접 기록한다.

`format`은 `bvh`(기본) 또는 `fbx`다. 값을 생략하면 `bvh`로 읽는다 — 구버전 클라이언트가 계속 동작해야
하기 때문이다.

**무엇을 내보낼지는 이 엔드포인트가 정한다.** 해당 `(jobId, personIndex, candidateId)`에 유효한 조정본이
있으면 private S3에 보관된 조정본을, 없으면 도원 서버(`GET /pose/{id}/bvh`)의 베이스 BVH를 프록시한다.
클라이언트는 어느 쪽인지 몰라도 이 URL 하나만 내려받으면 된다 — 추론 서버의 `/refined/{handle}`를 직접
호출해서는 안 된다(그 파일은 추론 태스크의 로컬 디스크에 있어 태스크가 교체되면 사라진다).

조정본을 보관했다고 기록해 놓고 객체를 읽지 못하면 베이스로 안전 전환하고 `export_events`에
`variant=base`, `fallback_reason=refined_object_missing`을 남긴다. 조정본도 원본과 HIERARCHY·채널 순서가
같으므로 CSP 축 보정·드래그 로직은 달라지지 않는다.

**`409 POSE_UNAVAILABLE`**: 추론이 릴리스 시점에 격리한 포즈(`pose_quarantined`)다. 후보 목록은 `/analyze`
때 저장돼 있으므로 격리가 늘어나면 화면에 남아 있던 선택이 여기서 409로 돌아온다. **재시도로는 풀리지
않는다** — 클라이언트는 재시도 버튼이 아니라 "다른 후보를 선택" 경로를 보여줘야 한다.

### `characterId` — 저장할 체형

`format=fbx`일 때만 읽는다. 생략하면 배포 기본값(`CONVERTER_CHARACTER_ID`)으로 변환한다.

| 상황                                        | 응답                        |
| ------------------------------------------- | --------------------------- |
| 목록에 있고 지금 만들 수 있음               | 그 체형으로 변환            |
| 우리가 모르는 값                            | `400 INVALID_CHARACTER`     |
| 아는 체형인데 지금 못 만듦(artifact 미배포) | `409 CHARACTER_UNAVAILABLE` |
| `format=bvh`에 함께 옴                      | **무시한다**(400 아님)      |

BVH에서 무시하는 이유: BVH는 동작만 담아 체형이 들어갈 자리가 없는데, 클라이언트와 BFF는 따로
배포되므로 400으로 막으면 구버전 클라이언트의 저장이 통째로 깨진다.

⚠ **조용히 기본 체형으로 대체하지 않는다.** 고른 체형과 파일이 일치하는 것이 이 기능의 전부다 —
대체하면 사용자는 다른 인형을 받고도 알 방법이 없다. 두 오류 모두 재시도로 풀리지 않으므로
클라이언트는 "다른 모델 선택" 또는 "기본 모델로 저장" 경로를 보여준다.

### `format=fbx` — V3.2 FBX 변환

최종 BVH 바이트를 확정하는 규칙은 위와 **똑같다**. 그 뒤에 내부 Converter API `POST /convert`를 인물마다
한 번 호출해 rigged FBX를 받는다(`character_id`는 위 규칙으로 정한 값, `frame=0`,
`output_mode=rigged_rest`, `apply_root_translation=false`, `mirror=false`).

응답을 내보내기 전에 세 가지를 대조한다. 하나라도 어긋나면 그 FBX는 **폐기**한다.

```text
X-Standin-Source-BVH-SHA256 == sha256(우리가 보낸 최종 BVH)
X-Standin-Artifact-SHA256   == sha256(응답 본문)
X-Standin-Solver-Version    == chain-transport-v3.2.5
```

성공하면 `converter` 구조화 로그(`convert_completed`)에 `conversionId`·`finalBvhSha256`·
`fbxArtifactSha256`·`artifactKind`를 남긴다. converter의 CloudWatch 로그와 잇는 키가 `conversionId`다.

mirror는 **converter가 한 번만** 적용한다. BFF가 BVH rotation을 직접 미러링하지 않고, CSP 단계도 같은
반전을 다시 하지 않는다. 현재는 사용자에게 노출하지 않아 항상 `false`다.

| 상태  | 코드                    | 재시도                            |
| ----- | ----------------------- | --------------------------------- |
| `409` | `FBX_UNAVAILABLE`       | converter가 꺼진 배포. BVH로 저장 |
| `409` | `CONVERTER_REJECTED`    | ✗ 같은 입력은 계속 거부된다       |
| `409` | `CONVERTER_INTEGRITY`   | ✗ lineage 불일치. 운영 확인 필요  |
| `503` | `CONVERTER_UNAVAILABLE` | ○                                 |
| `504` | `CONVERTER_TIMEOUT`     | ○                                 |
| `502` | `CONVERTER_FAILED`      | ○                                 |

FBX 변환이 실패해도 **BVH로 조용히 바꿔 내려보내지 않는다.** 사용자가 고른 포맷과 저장된 파일이 달라지면
클립스튜디오에서 열리지 않는 이유를 알 방법이 없다.

---

## 관리자 품질 검토

모든 관리자 경로는 `X-Beta-Admin-Token` 헤더가 필요하고, 접근은 `admin_access_audit`에 기록된다.

토큰은 **사람마다 다르게 줄 수 있다.** `standin/<env>/beta-review-token` 시크릿 값이 `{"보라":"...","도원":"..."}` 형태의 JSON이면 앱이 토큰으로 검토자를 식별해 `admin_access_audit.reviewer`에 그 이름을 남기고, `GET /v1/admin/ops` 응답의 `reviewer`로도 돌려준다(대시보드 우측 상단에 뜬다). 값이 JSON이 아니면 단일 토큰으로 읽고 이름은 `beta-reviewer`가 된다 — 전환 순서는 [README](../README.md)의 「팀원에게 열어 줄 때는 사람별 토큰으로 준다」 참고.

이름은 한글을 포함한 유니코드 글자·숫자와 `_.@-`를 받고 공백·제어문자는 막는다(최대 40자). 규칙에 맞지 않는 항목은 조용히 버린다 — 오타 하나로 관리자 경로 전체가 닫히면 장애 중에 대시보드를 못 여는 쪽이 더 위험하다. 대신 값을 바꾼 뒤에는 각자 한 번씩 열어 `reviewer`에 자기 이름이 뜨는지 확인한다.

### 설치 명부

`GET /v1/admin/review/installations`

어떤 설치가 있는지 최근 접속 순으로 준다. 쿼리는 `limit`(1~50, 기본 20) · `cursor` · `activeOnly`(`true`면 철회·삭제 요청 설치를 뺀다. 기본은 `false` — 그 설치에 기록이 남아 있는지 확인하는 자리이기도 하다).

```json
{
  "items": [
    {
      "installationId": "inst_...",
      "createdAt": "2026-09-01T...",
      "lastSeenAt": "2026-09-11T...",
      "appVersion": "0.1.1-beta.7",
      "osName": "windows",
      "osVersion": "11",
      "locale": "ko",
      "consentVersion": "2026-08-02",
      "revokedAt": null,
      "deletionRequestedAt": null,
      "jobCount": 12,
      "failedCount": 1,
      "lastJobAt": "2026-09-04T00:29:24.879Z"
    }
  ],
  "nextCursor": "eyJ..."
}
```

`jobCount`·`failedCount`는 **그 페이지에 실린 행에 대해서만** 센다(LATERAL). 전체를 GROUP BY로 말면 설치가 늘수록 한 페이지를 여는 비용이 전체 Job 수에 비례한다.

정렬 기준이 `lastSeenAt`이라 페이지를 넘기는 도중 값이 바뀌면 그 행이 첫 페이지로 올라간다. 고정 스냅샷 대신 "지금 기준"을 보여 주는 선택이다. `lastJobAt`이 `null`이면 접속만 하고 분석은 돌리지 않은 설치다.

### 설치 단위 작업 기록

`GET /v1/admin/review/installations/{installationId}/jobs`

특정 설치가 무엇을 돌렸고 무엇이 실패했는지 훑는다. 쿼리는 사용자용 `GET /v1/analysis/jobs`와 같다 — `limit`(1~50, 기본 20) · `cursor` · `status`(`queued`|`running`|`completed`|`failed`).

```json
{
  "installation": {
    "installationId": "inst_...",
    "createdAt": "2026-08-01T...",
    "lastSeenAt": "2026-09-11T...",
    "appVersion": "0.4.2",
    "osName": "windows",
    "osVersion": "11",
    "locale": "ko-KR",
    "consentVersion": "2026-08-02",
    "revokedAt": null,
    "deletionRequestedAt": null
  },
  "items": [
    {
      "jobId": "job_...",
      "status": "failed",
      "createdAt": "2026-09-11T...",
      "completedAt": null,
      "errorCode": "INFERENCE_TIMEOUT",
      "source": "capture",
      "personCount": 0,
      "selectionCount": 0,
      "hasSelection": false,
      "thumbnailUrl": null,
      "inputAvailable": true,
      "inputWidth": 1920,
      "inputHeight": 1080
    }
  ],
  "nextCursor": "eyJ..."
}
```

`items`는 사용자 화면과 같은 모양이다. 검토자가 사용자와 다른 것을 보면 "지금 사용자에게 뭐가 보이나"를 판단할 수 없기 때문이다. 두 가지만 다르게 읽는다.

- `thumbnailUrl`은 **설치 토큰이 필요한 경로**다. 관리자 토큰으로는 열리지 않는다.
- 원본 러프는 목록에 없다. `inputAvailable: true`인 Job을 아래 상세로 열면 서명 URL이 나온다. 목록에 20건치 서명 URL을 달면 한 번의 조회가 그 설치의 사진 전부를 꺼내는 열쇠가 된다.

| 상태                | 언제                                                                |
| ------------------- | ------------------------------------------------------------------- |
| `400 INVALID_INPUT` | installationId 형식이 아니거나 `limit`·`cursor`·`status`가 잘못됐다 |
| `404 NOT_FOUND`     | 없는 설치. 기록이 0건인 설치는 `items: []`로 구분된다               |

### Job 상세

### 최근 Job (설치 무관)

`GET /v1/admin/review/jobs?limit=20&cursor=&status=completed&scope=users`

`scope`는 작업 탭의 구분이다. `users`는 개발자 설치를 늘 빼고, `developer`는 개발자로 표시한 설치의 Job만 돌려주며 항목에 `developerLabel`이 붙는다. 생략하면 `users`와 같다. 동의 범위는 어느 쪽이든 같다.

설치 id를 모르는 상태에서 "방금 들어온 분석"부터 본다. 정렬·커서·`status`는 설치별 목록과 같은 규칙이고(`(created_at, id)` 내림차순), 항목에 `installationId`가 한 칸 더 붙어 거기서 그 설치의 전체 기록으로 넘어갈 수 있다.

**서명 URL은 없다.** 목록 한 번이 사진 여러 장을 한꺼번에 여는 열쇠가 되지 않게 하는 방침은 설치별 목록과 같다. 원본은 상세에서 한 건씩 연다. 열람은 `review_recent_jobs`로 기록된다.

`GET /v1/admin/review/jobs/{jobId}`는 한 건을 끝까지 보여 준다 — 5분짜리 원본 서명 URL, 인물·스켈레톤, 후보, 확정 선택, refine 산출물, 사용자 피드백, 추론 메타.

```json
{
  "jobId": "job_...",
  "status": "completed",
  "createdAt": "2026-09-04T...",
  "inputUrl": "https://...",
  "inputUrlExpiresInSeconds": 300,
  "image": { "width": 900, "height": 1200 },
  "cutSummary": {
    "route": "core",
    "countConfidence": "high",
    "detectorCount": 2,
    "vlmCount": 2,
    "vlmTags": { "shot": "full_half", "action": "standing" }
  },
  "inferenceMetadata": { "solver": "v3.2.5", "poseLibraryVersion": "v2.5" },
  "people": [
    {
      "personIndex": 0,
      "confidence": "high",
      "candidateCount": 3,
      "box": [120, 80, 360, 720],
      "tags": { "action": "standing", "view": "front" },
      "skeleton": {
        "schemaVersion": "coco17-v1",
        "keypoints": [[450, 180]],
        "scores": [0.91]
      },
      "jointScores": { "values": [0.91], "source": "effective" },
      "skeletonState": "valid",
      "skeletonSource": "full_image",
      "coverageClass": "full",
      "fallbackMode": "none",
      "slotOrigin": "vlm",
      "lowerBodyObserved": true,
      "refineAllowed": true,
      "refinableLimbs": ["left_arm"],
      "personTags": {
        "action": "reaching",
        "view": "three_quarter",
        "source": "vlm_person"
      },
      "poseDescription": {
        "status": "valid",
        "reasons": [],
        "searchText": "서서 오른팔을 머리 위로 올린 자세",
        "bodyDetails": "오른팔을 올리고 왼팔은 몸 옆으로 내리고 있다.",
        "certainty": "high",
        "visibleScope": "full",
        "postures": ["standing"],
        "actions": ["reaching"],
        "objects": []
      },
      "searchSignals": {
        "rankDistance": 0.182,
        "distanceMetric": "pos",
        "searchStability": "stable",
        "confidenceThreshold": 0.45
      },
      "outputScope": {
        "selection": "auto",
        "detected": "full",
        "detectionSource": "vlm_person",
        "resolved": "full",
        "resolutionSource": "auto"
      }
    }
  ],
  "candidates": [
    {
      "person_index": 0,
      "candidate_id": "...",
      "pose_id": "...",
      "rank": 1,
      "view": "front",
      "distance": 0.13,
      "rerank_score": 0.89,
      "match_level": "exact"
    }
  ],
  "selections": [{ "person_index": 0, "candidate_id": "...", "rank": 2 }],
  "refined": [
    {
      "personIndex": 0,
      "candidateId": "...",
      "poseId": "...",
      "refined": true,
      "reason": "P3a 관통 복구",
      "limbs": ["left_forearm"],
      "bvhUrl": "https://...",
      "thumbnailUrl": "https://..."
    }
  ],
  "feedback": "손 위치가 어색해요"
}
```

`people`은 `analysis_people`을 파싱해 내보낸다(2026-10-06부터 camelCase다. 그 전에는 row를 그대로 실어 `skeleton_json`이 문자열이었다). 화면이 쓰지 않는 서버측 전용 컬럼 `refine_context_json`·`raw_scores_json`은 응답에 넣지 않는다 — 전자에는 같은 관절 좌표가 또 들어 있다.

- `skeleton.keypoints`는 **원본 러프의 픽셀 좌표**다. 겹쳐 그리려면 `image`(= `jobs.input_width/height`)가 필요하다. 옛 Job은 두 컬럼이 비어 있어 `image`가 `null`이다.
- `skeleton.scores`를 그대로 쓰면 안 된다. 추론이 refine을 막은 인물은 그 배열을 0으로 덮어쓴다(Standin-server `pipeline.py::_apply_refine_policy`). `jointScores`가 그 경우 마스킹 전 `raw_scores`로 갈아 끼우고 `source`로 어느 쪽인지 알려 준다(`effective` | `raw` | `none`).
- `tags`는 **컷 단위** VLM 태그다(shot·action·view·relationship). 같은 컷의 모든 인물이 같은 값을 받는다.
- `personTags`는 **인물별** 태그다(P2). `null`이면 그 Job은 인물별로 물어본 적이 없다(프롬프트 `p1-scope` 또는 구 추론). `source`가 `unknown`이면 물었는데 VLM이 모른다고 답한 것이다 — 이 둘은 다른 상태라 화면도 다르게 적는다.
- `poseDescription`은 러프에서 추출한 **인물별 자연어**다. 검색 문장(`searchText`)과 자세 설명(`bodyDetails`)은 각각 최대 4,000자이며, 문자열이 없으면 `null`이다. 태그와 판정 근거 배열은 최대 20개, 각 값은 최대 80자다. `status`는 추론의 `valid`, `too_generic`, `empty`, `not_visible`, `low_certainty`, `vlm_error`, `not_requested` 값을 보존하며, 알 수 없으면 `null`이다. 기록 자체가 없는 과거 작업은 `poseDescription: null`로 반환하여 추출 오류와 구분한다. 기존 품질 검토용 `person_tags_json`에 함께 저장하므로 동의 철회 시 삭제되며, 공개 분석 응답에는 포함하지 않는다. 이 변경은 이후 분석부터 기록하며 과거 작업을 재추론하지 않는다.
- `cutSummary.vlmTags`는 VLM이 **실제로 말한** 컷 태그라 `tags`와 다를 수 있다. `tags`는 추론이 `other`·`front`로 좁힌 뒤의 값이다.
- `outputScope`는 `jobs.result_json`을 먼저 쓰고(사용자가 고른 구도가 거기 있다), 없을 때만 `analysis_people.output_scope_json`으로 메운다. 어느 쪽이든 저장된 파생 필드를 믿지 않고 다시 계산한다.

`GET /v1/admin/product`의 응답에는 `accuracy`와 `usage`가 함께 온다.

- `accuracy`: `selectionRate`(완료 Job 중 고른 비율), `top1Rate`(고른 것 중 1순위), `meanReciprocalRank`, `exportRate`, 사유별 `feedback[]`와 `feedbackRate`, 날짜별 `trend`
- `usage`: `jobsStarted/Completed/Failed`, `failureRate`, `jobsPerDay`, `jobsPerActiveInstallation`, 날짜별 `trend`
- 둘 다 원본이 `daily_analytics_aggregates`라 **오늘은 들어 있지 않다**(하루가 끝나야 집계한다). `days`가 0이면 아직 마감된 날이 없다는 뜻이고, 비율이 `null`이면 분모가 0이라 "아직 모른다"는 뜻이다 — 0%와 구분한다.
- `meanReciprocalRank`는 날짜별 평균을 다시 평균 내지 않는다. 그날의 선택 수로 가중해 합산한다.

`refined`는 `refined_artifacts`를 그대로 싣되 `object_key`·`thumbnail_key`를 서명해 URL로 바꾼 것이다. **`refined: false`인 행도 뺴지 않는다** — 왜 조정하지 않았는지(`reason`)가 조정 결과만큼 중요하다. 그 경우 두 URL은 `null`이다.

### 관리자용 후보 썸네일

`GET /v1/admin/review/pose-candidates/{poseId}/thumbnail?view=front`

사용자 경로(`/v1/pose-candidates/...`)는 설치 토큰을 요구해 검토자가 열 수 없다. 프록시 본체는 같고 인증만 관리자 토큰이다. 포즈 라이브러리는 사용자 데이터가 아니라 공용 자산이라 서명 URL을 만들지 않는다.

`view`가 없으면 `400 INVALID_INPUT`. `ETag`와 `If-None-Match`를 그대로 통과시킨다.

⚠ `<img src>`로는 부를 수 없다. 관리자 토큰이 헤더로 가야 하므로 `fetch` → `blob` → `URL.createObjectURL`로 실어야 한다(대시보드가 그렇게 한다).

### 라이브러리 공백 관측 export

`GET /v1/admin/gaps/observations?days=90&cursor=…`

러프 데이터 선순환에서 쓰는 비식별 관측이다. 맞는 포즈가 없던 인물을 모아 라이브러리에 더할 포즈를 정한다. 받는 쪽은 Standin-server `python -m pose_gaps pull`이고, 항목 형식(schema 1)은 그 저장소의 `docs/POSE_GAP_LOOP.md`가 정본이다.

- 관리자 토큰에 더해 **`GAP_EXPORT_REVIEWERS`에 든 검토자만** 받는다. 아니면 `403 FORBIDDEN`이다. 한 번에 모든 사용자의 관측을 가져가는 경로라서 한 건씩 여는 검토 화면보다 좁게 연다.
- `GAP_EXPORT_HMAC_KEY`가 비어 있으면 `503 GAP_EXPORT_DISABLED`이다. 두 값은 인프라 시크릿 `standin/<env>/gap-export`에서 온다.
- `days`는 1~365, 기본 90이다. 첫 페이지가 범위를 그 시각에 고정하고, 다음 페이지는 `nextCursor`로만 받는다.
- 커서는 암호화돼 있고 한 시간 지나면 `400 INVALID_CURSOR`가 된다.
- 감사 기록: 페이지마다 `admin_access_audit`에 `gap_export_start` 또는 `gap_export_page`가 남는다. 첫 페이지에서는 운영 채널에 알린다.

```json
{ "schemaVersion": 1, "exportId": "…", "window": { "days": 90 }, "generatedAt": "…",
  "retention": { "localTtlDays": 14, "maxSnapshotAgeDays": 7 },
  "items": [ { "obs": "o_…", "inst": "i_…", "observed_on": "2026-10-05", "expires_on": "2027-10-05",
               "versions": { … }, "cut": { … }, "person": { … }, "candidates": [ … ], "behavior": { … } } ],
  "nextCursor": "v1.…" }
```

**항목에 넣지 않는 것**: 작업·설치 ID, 입력 해시, S3 key, bbox, 이미지 크기.

- 날짜는 일 단위, 관절은 0.1px로 반올림한다.
- `obs`·`inst`는 export마다 새 salt로 만든 HMAC이다. 같은 export 안에서만 같은 값이고 export끼리는 이을 수 없다.
- 응답 직전에 원본 ID 모양 값을 검사한다. 하나라도 걸리면 그 페이지는 `500 GAP_EXPORT_PRIVACY`로 막고 알린다.

**대상 행**

- 뷰 `gap_observations_v1`에서 읽는다. 완료된 작업 중 철회·삭제 요청이 없는 설치의 행만 담고, 쿼터 면제 설치(개발 단말)는 뺀다.
- 원본 테이블 위의 뷰라서 작업 삭제·동의 철회·365일 정리 때 함께 사라진다.
- 관절이 없는 인물은 담지 않는다.

### 라이브러리 공백과 VLM 프롬프트 지표

`GET /v1/admin/product?days=7`(1~90) 응답에 두 섹션이 있다. 대시보드 제품 지표 ⑥·⑦이다.

- `library.weeks[]`: 주(월요일 시작, UTC) × 라이브러리 버전 × coverage별 집계.
  - 인원: `people`, `eligible`
  - 공백 구간: `weakGap`, `strongGap`, `extractionSuspect`
  - 비율(%): `gapRate`, `strongGapRate`, `selectionRate`, `irrelevantRate`
  - `top1Median`
- 비율의 분모는 `eligible`이다.
  - 적격 조건: VLM 인물 슬롯, 전체 이미지 추출, valid/partial, full/reduced, 전신 검색, 얽힘 아님, 관절 오류 피드백 없음.
  - 이 조건은 Standin-server `pose_gaps/eligibility.py`의 운영 조건과 같다.
- 경계 `library.thresholds`는 `{ weak: 0.25, strong: 0.35, extractionCap: 0.6 }`(pose_gaps와 같음)이다. 0.6을 넘는 거리는 공백이 아니라 추출 실패 의심으로 따로 센다.
- `vlm.prompts[]`: 프롬프트 버전별 `routes`, `countConfidenceHighRate`, `personTagFillRate`, `personTagSources`. 버전을 저장하기 전의 분석은 `unrecorded`다.
- 개발 단말(쿼터 면제 설치)은 뺀다.
- 원본이 365일 뒤 지워져도 버전 사이 비교가 남도록 `daily_library_aggregates`에 ID 없는 일별 집계를 둔다. Top-1 거리는 0.05 구간 히스토그램으로 둔다.

`GET /v1/admin/ops` 응답의 `inferenceLibrary`(`{ version, source, contentSha256 }` 또는 `null`)는 추론 `/healthz`가 알려 준, 지금 떠 있는 포즈 라이브러리다. 대시보드에서는 추론 상태 옆에 뜬다.

---

## 운영 스위치 (kill switch)

토큰이 틀리면 다른 관리자 경로와 마찬가지로 `404`로 응답한다(경로 존재를 숨긴다).

`GET /v1/admin/flags`

```json
{
  "analysisEnabled": true,
  "reason": null,
  "updatedAt": null,
  "globalDaily": { "day": "2026-08-11", "used": 42, "limit": 0 }
}
```

`PUT /v1/admin/flags/analysis_enabled`

```json
{ "enabled": false, "reason": "Gemini 비용 급증" }
```

```json
{
  "analysisEnabled": false,
  "reason": "Gemini 비용 급증",
  "updatedAt": "2026-08-11T...",
  "propagationSeconds": 5
}
```

값은 DB(`service_flags`)에 있어 **재배포 없이** 모든 태스크에 반영된다. 각 태스크는 5초 캐시를
쓰므로 전파에 최대 5초 걸린다. 꺼진 동안 `POST /v1/analysis/jobs`는 `503 SERVICE_PAUSED`를
반환하며, 이미 접수된 Job의 폴링·결과 조회는 그대로 동작한다. 토글은 `admin_access_audit`에
`pause_analysis`·`resume_analysis`로 남는다.

> 도원 서버가 `409`(합성 단계, 실 BVH 미존재)를 주면 그대로 전달된다.

---

## 인증

JWT access(짧게) + refresh(회전). 비밀번호는 argon2 해시. `/v1/auth/*`는 공개.
로그인 방식: **local(이메일+비번, 이메일 인증 필요)** + **소셜(google·kakao·naver)**.

**토큰 응답 형태**(login·refresh·oauth exchange 공통):

```json
{
  "user": {
    "id": "user_...",
    "email": "a@b.com",
    "displayName": "작가",
    "provider": "local",
    "emailVerified": true
  },
  "accessToken": "eyJ...",
  "accessTokenExpiresAt": "2026-07-16T14:18:54.000Z",
  "refreshToken": "eyJ..."
}
```

(refresh 응답은 `user` 없이 토큰 3필드만)

### local 이메일 인증 흐름

`register → (인증 메일) → verify-email 클릭 → login`. 인증 전에는 login이 `403`.

- **POST /v1/auth/register** — `{ email, password(8자+), displayName? }`
  → `201 { user, requiresEmailVerification: true }` (⚠ 토큰 미발급) + 인증 메일 발송. 중복 `409 EMAIL_TAKEN`.
  (SMTP 미설정 시 dev에서는 인증 링크가 **서버 콘솔**에 출력됨)
- **GET /v1/auth/verify-email?token=…** — 인증 링크 처리(성공/실패 HTML).
- **POST /v1/auth/resend-verification** — `{ email }` → 항상 `{ ok:true }`(계정 존재 비노출). 미인증 local이면 재발송.
- **POST /v1/auth/login** — `{ email, password }` → `200` 토큰. 불일치 `401 INVALID_CREDENTIALS`, 미인증 `403 EMAIL_NOT_VERIFIED`.

### 소셜 로그인 (google · kakao · naver)

브라우저 리디렉트 기반 authorization code flow. BFF가 code 교환·프로필 조회·유저 upsert·토큰 발급을 담당.

- **GET /v1/auth/oauth/:provider/start** — provider 인가 페이지로 `302`. 미설정 provider면 `400 PROVIDER_UNAVAILABLE`.
- **GET /v1/auth/oauth/:provider/callback?code&state** — provider code 교환 → 프로필 조회 → 유저 upsert.
  - `OAUTH_SUCCESS_REDIRECT` 설정 시 그 URL로 `302`(쿼리에 **1회용 `code`만**). 미설정이면 토큰 JSON(dev/curl).
  - CSRF: state httpOnly 쿠키 검증(불일치 `400 OAUTH_STATE_MISMATCH`).
  - provider 콘솔에 등록할 Redirect URI: `{PUBLIC_URL}/v1/auth/oauth/{provider}/callback`.
  - 소셜 이메일이 기존 다른 방식 계정과 겹치면 `409 EMAIL_TAKEN`(자동 링크 안 함).
- **POST /v1/auth/oauth/exchange** — `{ code }` → `200` 토큰(login과 동일 형태). 만료·재사용 `401 INVALID_CODE`, 누락 `400 INVALID_INPUT`.
  - 콜백이 넘긴 **60초 1회용** 코드. 서버에는 SHA-256 해시만 저장하고, 소비는 확인·삭제를 한 문장으로 처리해 중복 사용을 막는다.
  - ⚠ 토큰을 딥링크 URL(`standin://…?accessToken=`)에 실으면 OS 로그·최근 실행 기록에 장기 자격증명이 남는다(클라 `docs/06 §6` 금지). 그래서 코드만 넘긴다.

### 세션

- **POST /v1/auth/refresh** — `{ refreshToken }` → `200` 새 토큰 쌍. **회전**(재사용 `401` — ADR-002 single-flight).
- **POST /v1/auth/logout** — `{ refreshToken }` → `{ "ok": true }`.
- **GET /v1/users/me** 🔒 — 현재 유저(`{ id, email, displayName, provider, emailVerified }`). 세션 복원용.

> 저장: 유저·refresh jti·oauth 교환코드·Job은 **PostgreSQL**(BFF 전용·추론 poses.db와 분리)에 영속한다. 접속 정보는 `DATABASE_URL`.

### 관측 상체 검색 (2026-10-02)

- `coverageClass=upper_only`: 골반 기준을 쓸 수 없어, 관측된 어깨·팔만으로 검색한 후보.
  `confidence=low`, `fallbackMode=soft`, `refineAllowed=false`, `refinableLimbs=[]`.
  거리의 단위가 달라 전신 일치도 임계값으로 승격하지 않는다.
- 혼합 구도의 두상 인물은 후보 없이 `candidateShortfallReason=HEAD_SEARCH_UNSUPPORTED`.
  같은 컷의 검색 가능한 인물에는 영향이 없다.
- 출력 범위 수동 선택은 검색을 재실행하지 않는다. 관측 관절과 출력 설정은 별개다.
  부분 FBX 지원은 아래 `outputScopeCropping` 계약을 따른다.
- 구 응답의 누락 필드는 기존 폴백 처리. 실제 부분 검색은 새 분석부터 적용된다.

### 부분 FBX 출력과 검토 미리보기 (2026-10-02)

`outputScopeCropping`은 converter `/healthz`의 건강 상태, 고정 solver 버전,
`framing_version=skin-regions-v1`, full/half/bust/shoulder_head/head 지원을 확인한 경우에만 true다.
false/누락이면 기존 전신 출력과 설정 저장 안내를 유지한다.

`GET /v1/pose-candidates/:poseId/framed?jobId=…&personIndex=…&candidateId=…&outputScope=half&format=preview`
는 실제 최종 FBX를 재import해 만든 정면 PNG를 반환한다. 같은 URL에서 `format=fbx`는 그 FBX다.
optional `characterId`는 두 요청에 동일하게 적용한다. 설치 인증, 소유 Job, 확정 후보,
poseId를 매번 검사하며 outputScope는 서버 저장 resolved 값과 일치해야 한다.
다르면 `409 OUTPUT_SCOPE_CHANGED`; 변환 실패 시 전신 파일로 대체하지 않는다.
응답은 `private, no-store`, `X-Standin-Output-Scope`, FBX의 `X-Standin-Artifact-SHA256`를 포함한다.

기존 `/export` 요청과 BVH는 전신 동작을 유지한다. half는 상체+팔+손, bust는
가슴+어깨+목+머리(팔 제외), head는 머리 메시만 남기고 뼈대 계층은 전신으로 보존한다.
후보 카드의 기존 썸네일과 달리 **저장 전 확인 화면**에서 선택 범위를 렌더링한다.
이 기능은 얼굴만 있는 러프의 머리 방향 검색을 추가하지 않는다.
자세한 알고리즘·제한·검증은 `Standin-server/docs/BODY_SCOPE.md`의 3단계를 따른다.

## 후보별 표시 카메라 (candidate-camera-v1)

새 후보의 선택적 `camera`는 추론이 정한 Y-up 회전행렬과 원본 BVH SHA를 담는다.
`view`/`id`는 기존 검색 식별자다. `tags`의 view만 실제 표시 방향으로 바뀐다.
카메라가 있는 후보의 `thumbnailUrl`은 소유권을 확인하는
`/v1/pose-candidates/:id/aligned?jobId=...&personIndex=...&candidateId=...`다.
이 경로는 후보를 선택하기 전에도 같은 Job의 소유자에게만 제공한다. 선택적
`characterId`는 기존 모델 카탈로그로 검증한다. 회전값은 요청에서 받지 않는다.

BFF는 저장된 카메라를 refine과 `/convert-framed`로 전달한다. 원본이 변경되거나
격리되면 409다. Converter가 회전을 누락하면 integrity 오류이며 구 썸네일로
바꿔 성공시키지 않는다. 카메라·모델·소유자·작업이 다른 요청은 캐시가 분리된다.
캐시는 128 MiB/10분, 후보 렌더 대기는 16개, HTTP 대기는 최대 300초다. 후보 목록은 새 클라이언트에서 미리보기와 독립적으로 열린다.

FBX와 전신/반신/흉상/두상 미리보기에 같은 회전이 적용된다. BVH는 원래 방향을 유지한다.
구 작업은 camera가 없어 기존 경로를 사용하므로, 개선 적용 후에는 새로 분석해야 한다.
배포 순서: Converter → BFF → Inference. 느린 렌더로 화면 전체가 대기하지 않도록 progressive-preview 클라이언트도 함께 배포한다.

## Precomputed candidate previews

Camera candidates in GET job result additionally expose `previewModelUrl`.
GET `/v1/pose-candidates/:id/preview-model` takes the same jobId/personIndex/candidateId/
optional characterId as `/aligned`. It rechecks job ownership, current source
BVH digest, quarantine and character availability even for cached assets.
It returns a bounded static `model/gltf-binary` with no public cache URL.
Missing/stale assets return 503 immediately; this route never starts Blender.
Clients fall back to `/aligned` when unavailable or WebGL fails. Existing clients,
BVH downloads and final FBX/refined/cropped export contracts are unchanged.

## 체형 기본 설정·인물별 선택 저장 (body-selection.v1)

`BODY_SELECTION_ENABLED=true`인 새 작업에서 선택적 body 추천·선택 저장 계약을 제공한다. 기본은 off다.

- GET/PUT `/v1/installations/current/body-preferences`: 설치별 last_used/auto 모드와 체형 카드. PUT 본문은 `{ mode?, pickerVisibility?, expectedRevision, mutationId }`를 받으며 mode 또는 pickerVisibility 중 하나 이상이 필요하다. 과거 사용자 기본값 필드/모드의 새 쓰기는 `400 INVALID_INPUT`이다.
- GET/PUT `/v1/analysis/jobs/{jobId}/people/{personIndex}/body-selection`: inherit/manual/auto 선택 저장·조회.
- GET 같은 인물 경로의 `/body-options`: 적용 가능한 승인 체형 목록.
- GET result에 person별 bodyRecommendation/bodySelection 추가. 기존 포즈 후보는 유지한다.
- 변경에는 expectedRevision과 mutationId가 필요하다. 사용자 직접 선택이 추천보다 우선한다.
- capabilities.bodyPreviews는 false다. 이 단계는 이미지 렌더와 Export 체형 연결 완료를 의미하지 않는다.

요청/응답·오류·승인 manifest·호환 정책의 정본: [체형 선택 저장 설계](BODY_SELECTION_DESIGN.md).

### 아동형 자동 추천 제한 (2026-10-21)

현재 이미지 계약은 검증된 아동 디자인 근거를 제공하지 않는다. 따라서 아동 자산의 자동 추천은 `status=unavailable`, `body=null`, `reasonCodes`에 `child_requires_explicit_user_selection`을 기록한다. 나이 추정/비율/얼굴 스타일만으로 추천을 승격하지 않는다. 일반 성인/TOON64 추천은 유지한다.

명시적 manual 및 수동으로 고른 last_used 아동은 유지한다. 자동 아동 추천은 추천으로 쓰지 않고 공통 남성 기본형으로 시작한다. 과거 자동 아동 선택은 읽기 때 같은 정책으로 재검증한다.

### 체형 수치 조절 (body-shape.v1, 2026-10-14)

`BODY_SHAPE_EDIT_ENABLED=true`이고 승인 manifest의 asset에 `shape`가 선언된 체형만 수치 조절을 연다. 기본은 off이며, 끄면 기존 응답과 같다.

- manifest asset: `shape: { schemaVersion: "body-shape.v1", controls: [{ key, min, max, step, default, label? }], basic? }`. `label`(1–24자)은 화면 이름 — 체형마다 같은 key를 달리 부를 수 있다(예: 여성 `physique`="지방"). `basic`(1–12, 컨트롤 수 이하)은 앞에서부터 기본으로 보일 조절 수, 없으면 5(남성 5개 위3·아래2, 여성 7개 위4·아래3). key는 `^[a-z][a-z0-9_]{0,39}$`, `min < max`, `step > 0`, `default ∈ [min,max]`. 형식이 틀리면 카탈로그 전체를 닫는다.
- `GET .../body-options`: 조절 가능한 체형에만 `shape`(위 spec)를 싣는다.
- `PUT .../body-selection`: `intent: "manual"`일 때만 `shape: { controls: { key: number } }`를 받는다. 빠진 key는 default, 모르는 key·범위 밖·step에 맞지 않는 값은 `400 INVALID_SHAPE`, 조절을 선언하지 않은 체형은 `409 SHAPE_UNSUPPORTED`. 모든 값이 default면 `shape: null`로 저장한다(평범한 asset과 같은 렌더 키).
- `body-selection` 응답: `shape: { schemaVersion, controls, shapeSha256 } | null`. `shapeSha256 = sha256(["body-shape.v1", characterId, assetSha256, sorted controls])`. 체형이 더는 조절을 선언하지 않으면 `resolutionStatus: "unavailable"`.
- 설정 GET은 읽기 전용 `shapeEditable: [{ characterId, shape, displayName?, neutralPreview?, shapeRuntime? }]`를 제공한다. 작업 밖의 체형 커스텀에서도 같은 메타데이터를 사용한다. 개인 수치는 카드 API로 저장한다.
- `BODY_SHAPE_BAKE_ENABLED=false`(기본)이면 `shape`가 있는 선택은 `body-previews`와 체형 FBX export에서 `409 BODY_SHAPE_RENDER_UNSUPPORTED`로 거절한다 — 조절 전 체형을 조절한 것처럼 그리거나 저장하지 않는다.
- `BODY_SHAPE_BAKE_ENABLED=true`는 검증된 shape-bake.v2 converter와 일치하는 카탈로그를 배포한 뒤에만 켠다. on에서는 `/convert-framed`에 저장된 shape 전체와 `expected_shape_source`를 전달하고, 응답 `shape_sha256`과 `shape_bake`(rules·blend_sha256·controller_sha256)가 약속한 원본과 같은지 검증한다. 캐시 키에도 shapeSha256과 원본을 포함한다. 수치 체형 호출 상한은 `CONVERTER_SHAPE_TIMEOUT_MS`(기본 320000, converter `CONVERTER_SHAPE_TIMEOUT_SECONDS` 300보다 크게)다 — 굽기 1회 30~110초 실측.
- **체형 원본 바인딩 (2026-10-16 확정)**: manifest asset에 `shapeSource: { rules, blendSha256, controllerSha256 }`(컨트롤러 `VERSION`과 .blend·`standin_body.py` SHA-256). `shape`가 없는 asset에 선언하거나 형식이 틀리면 카탈로그를 닫는다. 수치 선택은 읽을 때마다 현재 카탈로그에서 `shapeSource`를 붙여 돌려주고(저장하지 않음), 원본이 없으면 굽기가 켜져 있어도 `409 BODY_SHAPE_RENDER_UNSUPPORTED`다. converter가 다른 원본이면 `409 SHAPE_SOURCE_MISMATCH` → BFF `CONVERTER_REJECTED`.
- 수치 변경 Top-K GLB는 정적 라이브러리 자산을 재사용하지 않고 PNG로 폴백한다. 최종 검토 GLB는 실제 최종 FBX에서 만들어진다.
- 실시간 체형 미리보기(`standin-shape-runtime.v1`, 2026-10-15 / `v2`, 2026-10-16): manifest asset에 `shapeRuntime: { path, sha256, bytes, format: "standin-shape-runtime.v1" | "standin-shape-runtime.v2", rules, preset }`. v2(표본 자산, 머리 `SSR2`)는 버전에 매이지 않고 머리말에 원본 해시를 담는다 — v2를 선언한 asset은 `shapeSource.rules`가 같아야 하고(아니면 카탈로그를 닫음), 서빙할 때 머리말의 원본이 `shapeSource`와 다르면 404다. `shape`가 없는 asset에 선언하면 카탈로그 전체를 닫는다. `rules`는 `^[a-z0-9][a-z0-9.-]{0,63}$`, `preset`은 `^[A-Z][A-Z0-9_]{0,31}$`, `bytes` ≤ 32 MiB.
  - `GET .../body-options`: 수치 조절이 열린 체형에만 `shapeRuntime: { url, sha256, bytes, format, rules, preset, source? }`(로컬 경로 없음). `source`는 asset의 `shapeSource`이며, 앱은 자산 머리말의 원본과 다르면 실시간 3D를 끄고 고정 그림을 쓴다. 같은 규칙의 프리셋은 같은 자산을 가리키고 `preset`만 다르다.
  - `GET /v1/models/:characterId/shape-runtime/:sha256`: 승인된 바이트를 그대로 준다(`application/octet-stream`, `Cache-Control: private, max-age=86400, immutable`). 크기·`SSR1` 머리·sha256이 manifest와 다르거나 체형 편집이 꺼져 있으면 404.
  - 클라이언트가 sha256·형식·규칙을 다시 검사하고 앱 안에서 계산해 "내 체형" 박스에만 그린다. 서버의 미리보기·FBX(converter)와는 별개다 — 이 자산이 있다고 수치 체형 렌더가 열리지는 않는다(`BODY_SHAPE_BAKE_ENABLED=false`일 때 409 가드 유지).

### 체형 카드 · 마지막 사용 체형 (2026-10-16)

체형 커스텀에서 만든 체형을 이름 붙인 카드("주인공 A")로 저장하고, 새 작업은 마지막으로 직접 고른 체형으로 시작한다. 카드는 설치(installation) 단위로 body-preferences 안에 저장된다.

- `supportsCardSelection: true`인 설정 응답에 한해 클라이언트는 직접 고른 카드의 `cardId`를 `manual`과 `shape.controls`에 더해 전송할 수 있다. 서버는 현재 설치의 카드와 모델·수치를 대조한다. 일치하지 않으면 `409 BODY_PREFERENCE_CONFLICT`를 반환한다. 카드 이름은 저장하지 않는다. 수치가 같은 카드도 사람별 선택과 다음 작업의 시작 체형에서 구분한다. 프리셋·직접 조절 시 `cardId`는 null이고 과거 기록에서는 생략될 수 있다. 카드 변경·삭제 후에도 기존 작업의 몸과 수치는 유지된다.
- `GET .../body-preferences`는 `cards: [{ cardId, name, characterId, controls, createdAt, updatedAt }]`와 `lastUsed: { characterId, controls | null, usedAt, cardId? } | null`을 반환한다. 과거 수치는 카드로 마이그레이션한다(아래).
- `POST .../body-preferences/cards` `{ name, characterId, controls, expectedRevision, mutationId }` — 카드 추가. `PUT .../cards/{cardId}` `{ name?, characterId?, controls?, expectedRevision, mutationId }` — 이름 변경·수치 변경(하나 이상). `DELETE .../cards/{cardId}` `{ expectedRevision, mutationId }`. 셋 다 응답은 GET과 같은 설정 전체이고 `revision`이 1 오른다(설정 PUT과 같은 revision·mutationId 규칙, 충돌은 `409 BODY_PREFERENCE_CONFLICT`).
  - 이름은 앞뒤 공백을 지운 1–24자(`400 INVALID_CARD_NAME`). 카드는 수치 조절이 열린 체형만(`409 SHAPE_UNSUPPORTED`), controls는 카탈로그의 수치 규칙으로 정규화한다(`400 INVALID_SHAPE`). 최대 48장(`409 CARD_LIMIT`), 없는 카드는 `404 CARD_NOT_FOUND`. 카탈로그 프리셋은 카드가 아니다 — 이름을 바꾸거나 지울 수 없다.
  - 카드의 성별은 따로 저장하지 않는다. `characterId`(기준 체형)의 종류를 따른다.
- 지원 모드는 `last_used`(새 설치 기본)와 `auto`다. `last_used`는 마지막 수동 선택의 체형·수치가 유효하면 그대로 쓰고, 최초 사용·삭제된 체형·무효 수치는 공통 남성 기본형으로 시작한다.
- `auto` 및 인물별 명시적 `auto`는 정상 추천을 사용한다. 추천 없음·실패·disabled·not_applicable·지원 불가이면 같은 남성 기본형을 사용한다. 유효하지만 그림과 다른 추천을 실패로 임의 판단하지 않는다.
- `manual`은 언제나 직접 고른 체형·수치를 유지한다. 자산 소실·해시 변경·변환 실패를 다른 체형으로 숨기지 않는다.
- 남성 기본형은 승인 카탈로그의 현행 `male-base-*` 자산이다. 작업 시작에 자산·버전·해시·리그를 고정한다. 구 snapshot에 이 정보가 없을 때만 현재 카탈로그에서 찾는다. 자산이 없거나 출력 조건을 만족하지 못하면 unavailable로 저장을 막는다. 후보가 없으면 not_applicable이다.

과거 저장 경계에서만 legacy를 읽는다. `fixed_default`는 `last_used`로 정규화하고 기존 `auto`/`last_used`, 카드, 마지막 선택을 보존한다. `shapeDefault`의 체형·수치는 `my-default` 개인 카드로 합치고, 현재 응답/다음 설정 쓰기에는 `defaultCharacterId`·`shapeDefault`를 넣지 않는다. 카드 삭제 후 다시 생기지 않는다. `catalog.defaultCharacterId`와 일반 모델 카탈로그 계약은 유지한다.

과거 작업의 `fixed_default`/`user_default_fallback`, 자동 기본형, 미확정 자동 선택은 작업 snapshot을 기준으로 읽기 때 다시 결정한다. 유효한 수동/마지막 선택과 정상 추천은 유지한다. GET은 DB·revision을 바꾸지 않고 다음 명시적 변경은 현재 계약으로 저장한다. 이전 mutation 응답도 반환 경계에서 정규화한다.

`manual` 선택 성공 시 `lastUsed`를 적되 설정 revision은 올리지 않는다. 기본형 선택은 lastUsed를 덮어쓰지 않는다.
  - ⚠ `lastUsed`에 수치가 있으면 그 인물의 선택에도 `shape`가 붙으므로 위 `BODY_SHAPE_RENDER_UNSUPPORTED` 가드가 똑같이 적용된다.

구형 고정 성인 6종과 `body-teen-male`, `body-teen-female`은 모델·체형 옵션 목록과 직접 선택에서 제외한다. `body-child` 아동 체형은 유지한다. 기존 청소년 선택/마지막 사용 체형은 현재 카탈로그로 재검증하며, 지원 종료 모델을 다시 렌더하거나 자동으로 다른 체형으로 덮어쓰지 않는다.

## 체형 Top-K 미리보기 자산 (2026-10-08, 1~2단계)

[체형 미리보기 계약](BODY_PREVIEW_DESIGN.md)을 따른다. 기존 설치 인증을 사용한다.

- GET `/v1/analysis/jobs/:jobId/people/:personIndex/body-previews`: 저장된 체형/selectionRevision과 원래 후보·camera에 연결된 manifest.
- GET 같은 prefix `/:renderKey/:candidateId/glb` 또는 `/png`: 기대 체형 hash·렌더 revision 검증, 완료 직전 최신 선택 재검사. URL query는 허용하지 않는다.
- `/result`의 person에 `bodyPreviewManifestUrl` 추가. `capabilities.bodyPreviewAssets`는 API 지원이고 `bodyPreviews=false`는 앱/Export 전체 미연결 상태를 유지한다.
- `renderable`/`renderingExecuted=false`는 목록만 결정됐다는 뜻이다. 개별 바이트 요청 성공 전 렌더 성공으로 표시하면 안 된다.
- GLB miss는 같은 manifest의 PNG로 폴백 가능. stale/권한/체형 변경 오류를 기본 남성 이미지로 대체하지 않는다.

## 체형 선택 UI 계약

[최종 확인·Export 및 차렷 카드 계약](BODY_SELECTION_UI_CONTRACT.md)을 추가한다. 기존 경로와 호환되는 opt-in 확장이다.


## pose_presentation v1 (2026-10-18)

추론 PR #99(develop 831efd38)의 `people[].pose_presentation`이 non-null이면 표시 기준은 이 계약이다.
BFF는 인물별 `posePresentation`으로 전달하며 library/review/generated 그룹, 순위, 개별 검색·생성 상태, 카메라, scope, 정책을 보존한다.
null/미포함만 기존 dynamic_search 경로를 유지한다. 알 수 없는 버전·계약 오류는 오류 표시로 남기며 다른 후보로 대체하지 않는다.

BVH 본문과 내부 경로는 공개 결과 JSON에 포함하지 않는다. 기존 analysis_people.refine_context_json의
비공개 posePresentationAssets에 보관하므로 기존 작업 소유권·보관·삭제 정책을 따른다.
앱은 BFF의 `GET /v1/analysis/jobs/:jobId/people/:index/pose-previews/:candidateId/:sha256`만 사용한다.
라이브러리는 고정 추론 getPoseBvh를 통해 읽고 SHA를 확인한다. 생성은 UTF-8 본문 바이트의 SHA를 검증하며 라이브러리 조회하지 않는다.
소유권·후보·인물·해시 불일치는 404/409이고 임의 URL이나 다른 파일로 폴백하지 않는다.
이 조회는 preview 전용이며 export 권한이 아니다. 모든 신규 후보의 auto_apply/refine/export/release/actual_mesh_validated=false를 유지한다.

앱은 BVH frame 0의 관절을 Three.js로 렌더하고, hip midpoint 이동·hip-to-shoulder 길이 정규화 후
서버 rotation을 한 번 적용한다. 원근은 xy=(x,-y)/(z+distance_torso), 정사영은 xy=(x,-y)와 동등한 투영을 사용한다.
full/half/shoulder_head/head 범위를 적용하며 카메라 또는 범위가 유효하지 않으면 표시 실패를 알린다.
미리보기에서 좌우 회전과 기준 시점 복원이 가능하다. 관절 기반 뷰어이며 실제 체형 메시의 피부 안전 인증이나 보정·저장 기능은 제공하지 않는다.
기본 인체 계획은 미렌더 상태로 표시한다. 제공된 비공개 BVH/JSON은 Git에 올리지 않는다.
## 손 라이브러리 선택

`HAND_SELECTION_ENABLED=true`이며 추론·converter의 손 라이브러리가 일치하면
`capabilities.handSelection=true`를 반환한다. 기본은 false다.

- `GET /v1/hands/catalog`: 분류·프리셋·인증된 썸네일 URL·library hash.
- `GET /v1/hands/{preset}/thumbnail?side=left|right`: 인물 기준 양손 PNG.
- `GET /v1/analysis/jobs/{id}/people/{index}/hands`: 저장된 손과 원본 추천.
- `PUT /v1/analysis/jobs/{id}/people/{index}/hands`: `{left?, right?, library_sha256, expectedRevision}`.

선택은 기존 Job 결과 JSON에 영속화하며 인물별 revision으로 경합을 막는다.
손이 선택된 최종 `/framed` 요청은 `handSelectionRevision`을 요구하고,
FBX 저장에는 미리보기의 `reviewKey`도 필요하다. BVH에는 손 모양을 굽지 않는다.
요청·응답·오류·캐시·배포 조건은 [손 선택 연동](HAND_SELECTION_INTEGRATION.md)을 따른다.

손 썸네일 `GET /v1/hands/{preset}/thumbnail`은 선택적 `library=<SHA-256>`을 검증한다.
PNG/304 응답의 `X-Standin-Hand-Library-SHA256`으로 카탈로그 일치를 확인할 수 있다.
미준비는 404 `HAND_THUMBNAIL_UNAVAILABLE`, 라이브러리 변경은 409 `HAND_LIBRARY_CHANGED`다.
## 직접 자연어 포즈 검색

`GET /v1/semantic-search/capabilities`, `POST /v1/semantic-search`는 설치 인증을 사용한다. `query`와 `topK`(양의 안전 정수 또는 명시적인 `null`, 생략 시 5)로 검색하고 정식 또는 근접 후보가 있으면 `jobId`를 반환한다. 자동 refine·release는 금지하며 원본 해시에 바인딩된 후보의 수동 저장은 위 계약을 따른다. 이미지 없는 `source=semantic` 결과의 `image`는 null이다. 자연어 작업은 이미지 기반 refine/search-fit camera를 허용하지 않으며 정면 참고 카메라의 체형 검수는 지원한다. `topK:null`은 검색 기준을 통과한 전체 결과를 전달하며 BFF에서 5/20개로 자르지 않는다. capabilities의 `supportsAllResults:true`로 이를 알리고, 기존 앱용 `maxTopK:20` 힌트는 유지한다. `supportsProgressiveResults:true`인 BFF에 `progressive:true`를 추가하면 전체 검색 순위의 스냅샷을 저장하고 첫 20개만 준비한다. `GET /v1/semantic-search/:jobId/pages?cursor=…`로 다음 20개를 읽는다. 자세한 커서·소유권·재시도·배포 계약은 [SEMANTIC_PROGRESSIVE_LOADING.md](SEMANTIC_PROGRESSIVE_LOADING.md)를 따른다. 기존 요청은 전체 결과 반환을 유지한다. 입력 제한, 별도 검색 rate limit, 오류, 기록·해시 계약은 [SEMANTIC_SEARCH_INTEGRATION.md](SEMANTIC_SEARCH_INTEGRATION.md)를 따른다.

두 기능의 공통 흐름·통합 검증·PR 제출 범위는 [HANDS_SEMANTIC_INTEGRATION.md](HANDS_SEMANTIC_INTEGRATION.md)를 따른다. 자연어 결과도 준비된 handSelection capability를 유지해 수동 손 선택을 사용할 수 있다.

손 조회 전용 PNG 및 문장 표시 계약의 최신 기준은 [통합 계약](HANDS_SEMANTIC_INTEGRATION.md)을 따른다. 문장 API는 추론 PR #96의 candidates/near_candidates를 별도 그룹으로 보존하며 source/tags/mirror_alternates를 전송하거나 가정하지 않는다.

### 자연어 검색 기본 남성 모델 미리보기

`GET /v1/analysis/jobs/:job/people/:index/pose-previews/:candidate/:sha/model`

완료된 semantic 작업 소유자만 조회할 수 있다. semantic-pose-presentation-v1의 full 라이브러리 검색/근접 후보만 지원하며 query(체형·format 포함)는 거절한다.
기본 남성 `standin-master-v2`를 고정 사용한다. 사전 계산된 정확한 BVH/캐릭터/revision의 표면이 없으면 동일 BVH로 기본 남성 모델을 렌더한다.
소유권·원본 BVH SHA·캐릭터 SHA·모델 revision을 확인하고, 작업 또는 모델 변경 시 응답을 폐기한다.
응답은 `model/gltf-binary` GLB만 반환하며 FBX는 반환하지 않는다. `X-Standin-Preview-Only: true`,
`X-Standin-Character-Id`, `X-Standin-Model-Version`, `X-Standin-Source-BVH-SHA256`,
`X-Standin-Character-SHA256`, `X-Standin-Model-Revision`, `X-Standin-Artifact-SHA256`을 제공한다.
20회/분/설치 한도이며 counter는 설치 데이터 삭제 시 함께 정리한다. 404(작업/후보/범위), 409(변경), 429(한도), 503(렌더/모델 실패)를 구분한다.
신규 후보 refine/release/export 금지와 actual_mesh_validated=false를 유지한다. 체형 선택은 제공하지 않으며 손 선택의 별도 PNG 참고 렌더는 기존 경로를 유지한다.

## 조회 전용 포즈의 체형 참고 PNG (2026-10-18)

`capabilities.presentationBodyPreviews`는 `posePresentation`의 조회 전용 후보에 저장된 인물별
체형/수치를 적용하는 기능이다. 기존 `bodyPreviews`와 별개이며 저장·보정 권한을 부여하지 않는다.
새 문장 검색 작업도 체형 설정을 시작 시점에 고정한다. 이전 이미지 작업의 `not_applicable`
선택은 원래 작업의 설정 snapshot으로 조회 시 복원하며 GET은 저장 상태를 바꾸지 않는다.
이전 문장 검색 작업은 아래 semantic 체형 선택 계약에 따라 소유권 잠금 아래 누락된 snapshot/선택만 초기화한다.

`GET /v1/analysis/jobs/:job/people/:index/pose-previews/:candidate/:bvhSha/body/:selectionRevision`

설치 인증·작업 소유권·인물·후보·비공개 BVH와 SHA를 검증하고 `body-selection`의 현재 체형,
수치 및 승인된 shape source로 기존 converter를 호출한다. 임의 쿼리 덮어쓰기는 허용하지 않는다.
`previewOnly=true`인 체형 선택은 카탈로그 자산 일치만 허용하며 기존 내보내기용 포즈 커버리지
검증을 대체하지 않는다. 생성 후보는 비공개 inline BVH를 사용하고 라이브러리로 조회하지 않는다.

PNG는 범위(full/half/bust/shoulder_head/head)와 저장된 카메라 회전을 적용한 **정사영 참고 이미지**이다.
원근 검색 투영과 동일하다고 주장하지 않으며 관절용 BVH 전송은 기존 계약을 유지한다.
성공해도 모든 후보의 `actual_mesh_validated`, `release_allowed`, `export_allowed`, `refine_allowed`는
false다. 정식 후보 배열에 합치지 않는다.

응답은 `private, no-store`이며 `X-Standin-Body-Revision`, `Character-SHA256`, `Shape-SHA256`
(고정 체형은 `none`), `Source-BVH-SHA256`, `Artifact-SHA256`, `Preview-Projection=orthographic`,
`Preview-Only=true` 헤더를 보낸다(각 이름에 `X-Standin-` 접두사).
`X-Standin-Output-Scope`도 최종 메시 범위를 담는다. 허용된 Tauri·개발 출처에서는
이 무결성·범위 헤더가 `Access-Control-Expose-Headers`에 포함되어 웹뷰가 읽을 수 있어야 한다.
특히 `Shape-SHA256`은 일반 체형 경로의 `Body-Shape-SHA256`과 별도 이름이다.
캐시는 소유자/작업/인물/후보/체형/수치/원본/범위/카메라/런타임에 묶이고 렌더 후 다시 검증한다.
선택이 바뀌면 409 `BODY_PREVIEW_STALE`, 미지원·원본 불일치면 409, 타 소유자면 404,
변환기 비활성/실패면 503이다. 클라이언트는 구 체형이나 기본 체형으로 조용히 폴백하지 않는다.

### 자연어 검색의 조회 전용 체형 선택

`semanticBodySelection=true`일 때 자연어 결과도 기존 인물별 `body-options`, `body-selection` GET/PUT과 체형 카드·수치 조절을 사용한다.
`bodySelection.previewOnly=true`이며, 검색 후보를 기존 내보내기용 포즈 허용 목록에 추가하지 않는다. 선택 가능한 체형은 승인된 체형 카탈로그의 정확한 asset/rig/measurement identity와 converter 가용 상태를 확인한다. 기존 이미지 결과의 포즈 허용 목록 검사는 그대로다.
새 semantic Job은 body policy를 캡처하고 선택을 초기화한다. 이전 semantic 기록은 소유권 행 잠금 아래 누락 상태만 초기화하며 수동 선택을 덮어쓰지 않는다. 체형 추천/이미지 기반 카메라/refine은 제공하지 않는다.

`GET {preview_bvh_url}/model?bodyRevision=N`은 저장된 체형 revision만 받는다. characterId/shape/format을 query로 주입할 수 없다.
응답의 `X-Standin-Body-Revision`, `X-Standin-Body-Shape-SHA256`(`none` 또는 SHA-256), Character-Id/SHA, Model-Revision, 원본 BVH SHA 및 GLB digest를 검증한다.
수치 조절 체형은 승인된 authoring source로 정확히 bake하며 미조절 모델로 대체하지 않는다. 변환 전후 선택 revision·body identity·shape/source·runtime 변경은 409로 응답을 폐기한다.
query 없는 기존 dev.172는 기본 남성 미리보기를 유지한다. 신규 후보의 자동 적용·refine·export·release와 actual_mesh_validated 금지는 그대로다.


### 수동 라이브러리 후보와 체형 결과의 통합 (2026-10-18)

직접 선택 가능한 라이브러리 후보는 소유 작업의 presentation 라이브러리 행과 ID/pose/SHA가 모두
일치해야 체형 Top-5와 저장 전 확인을 사용할 수 있다. 검색용 candidate-camera를 임의로 만들지
않고 저장된 presentation 카메라의 회전만 정사영 체형 렌더에 적용한다. 체형·편집 수치·승인된
shape source를 기존 변환기에 전달하며 PNG/GLB 확인과 FBX 다운로드는 같은 변환 결과와
reviewKey를 사용한다. 렌더 중 원본·카메라·체형·수치/source 변경은 409로 폐기한다.

새 수동 후보의 이 예외는 원본 해시가 확인된 라이브러리와 작가의 선택·확인에 한정된다.
기존 자동 포즈 커버리지 검사와 actual_mesh_validated=false, auto/refine 금지는 유지한다.
2026-10-19부터 hash-bound 참고/semantic은 별도 manualExportAllowed 계약으로 작가 검수 후 저장한다.
2026-10-20부터 유효한 inline 생성 후보도 별도 manualExportAllowed 계약으로 수동 선택·최종 확인·개별 FBX 저장을 지원한다. 후보가 없는 참고 인물은 저장 가능한 다른 인물의 체형 기능을
비활성화하지 않으며, 별도의 조회 전용 체형 미리보기를 유지한다.


## 체형 Top-K 출력 범위 연결 (2026-10-18)

body-previews.v1의 outputScope는 기존 full 전용에서 full/half/bust/shoulder_head/head로 확장한다.
저장된 인물 범위를 resolveOutputScope로 재계산하고, 해당 값이 없을 때만 유효한 presentation 범위를 사용한다.
동일 범위가 manifest/renderKey/PNG/GLB에 결합되며 변경 중인 이전 요청은 BODY_PREVIEW_STALE이다.
full GLB는 posed-mesh-v1, 부분 GLB는 scope·camera rotation이 적용된 framed-mesh-v1이다.
부분 GLB의 modelRevision은 framed exporter revision이다. 앱에서 rotation을 중복 적용하지 않는다.
수치 조절 체형 또는 부분 모델 capability가 없는 경우 GLB의 PREVIEW_NOT_READY(503) 뒤 같은 manifest의 PNG로 폴백한다.
권한·무결성·stale 오류에는 PNG 폴백하지 않는다. 원본 BVH·후보 순위·Export 정책은 바꾸지 않는다.
구 앱은 full만 허용하므로 새 BFF와 앱의 릴리스를 함께 조율해야 한다.

#### #91 추가분 통합
#92의 framed exporter revision과 PNG fallback 계약을 유지한다. 최종 범위 resolver를 카드·선택 체형·손·최종 확인에 공통 적용한다. source는 vlm_person/vlm_description/legacy_shot/observed_legs/unknown을 보존하고 meshScope를 결과에 저장한다. 자동 범위는 meshScope를 사용하며 수동 범위가 우선이다. shoulder_head와 수동 bust는 구분한다. 검색 순위/원본 BVH/검수 권한은 변경하지 않는다.

body manifest의 선택적 hands는 revision/library_sha256을 포함하며 renderKey와 PNG 손 identity에 결합한다. 손 선택이 있으면 GLB는 PREVIEW_NOT_READY이고 같은 manifest의 검증된 PNG를 사용한다. PNG/GLB 및 presentation body·손 PNG는 X-Standin-Output-Scope를 반환한다. 변경 중 늦은 범위·손·카메라 응답은 폐기한다.

### Actual default-human reference assets

`GET /v1/pose-candidates/default-body-template/:scope` requires installation context and reads one approved static template from inference. It verifies compressed asset hash, character, preview-only, method and scope. HTTP returns native gzip JSON; `X-Standin-Artifact-SHA256` and `X-Standin-Template-JSON-SHA256` describe decoded JSON, while `X-Standin-Template-SHA256` identifies the stored gzip. The matching client checks decoded bytes and the pinned default body before rendering. All five scopes are supported; no Converter runs.

`GET /v1/pose-candidates/:id/poster-source?jobId=...&personIndex=...&candidateId=...&scope=...` is an owned, completed-job reference source endpoint. It checks candidate/pose identity, current manual-priority scope, explicit lookup denial, registered/quarantine-safe source bytes and expected hash, then rechecks the immutable candidate snapshot/scope after reading. It returns bounded BVH bytes with source SHA, scope and preview-only headers. It grants no export/refine/actual-mesh permission. Inline presentation sources continue to use their existing owned hash-bound BVH reference route.

Poster responses may identify `X-Standin-Preview-Method=reference-skinning-v1` and `X-Standin-Template-SHA256`. This is actual default-human geometry with approximate reference retarget, not the frozen final Converter solver. It must be labeled as approximate reference. CORS exposes method/template/source provenance for desktop webviews. Unknown methods, wrong body/digests and lookup/source/scope changes fail closed. Selected-body detail/final export paths are unchanged.

Deployment prerequisites: matching inference reader/template endpoint and full verified five-scope asset snapshot; matching client loader and approximate-reference captions. Local staging and production snapshots were prepared separately; no remote write/deployment was performed by this change. See `Standin-server/docs/HUMAN_REFERENCE_POSTERS.md` and client counterpart for complete workflow and validation limits.

### 최종 메시 범위별 손 단계 제외

`resolvePersonOutputScope`의 최종 범위가 `full`/`half`일 때만 손 선택과 적용을 사용한다.
`head`, `shoulder_head`, 수동 `bust`는 Converter의 skin-region 규칙상 손 표면이 없다.
수동 `selection`이 자동 `meshScope`보다 우선하며 자동 `bust`→`half`는 손을 유지한다.

- 해당 인물의 GET/PUT `.../people/:index/hands`와 `.../pose-previews/:candidate/:hash/hands`
  는 소유권·완료·인물 검증 후 409 `HANDS_NOT_APPLICABLE`을 반환한다. 손 카탈로그 조회,
  선택 생성/변경, BVH 조회 및 손 변환을 실행하지 않는다.
- body manifest는 `hands: null`, renderKey는 저장된 손 선택과 독립적이다. 최종 `/framed`
  PNG/model/FBX도 손 라이브러리 확인, 손 revision 대기와 Converter 손 인자를 생략하고
  `X-Standin-Hand-*`를 반환하지 않는다. 체형·범위·원본·최종 검수 영수증은 유지한다.
- 저장된 손 선택은 보존한다. 범위를 `full`/`half`로 되돌리면 기존 revision/library 검사를
  다시 수행한다. 다른 인물의 손 처리는 유지한다. 렌더 중 범위 변경 결과는 폐기한다.
- 이는 손 적용의 불필요한 작업만 제외한다. 자동 release/refine 자격이나 수동 후보의 확정·
  최종 검수 요구는 변경하지 않는다. 추론의 검색 후 실제 피부 검사 정책은 별도 계약이다.

## 생성 참고 포즈 수동 저장 확장 (2026-10-20)

`source=generation`, `poseId=null`, 원래 candidateId와 원본 BVH 해시를 유지한다.
생성은 owned job/person/candidate의 비공개 자산으로만 조회하며 라이브러리 ID를 만들지 않는다.
`manualExportVersion=2` 마이그레이션은 기존 사용자 설정·선택을 덮어쓰지 않는다.
자동 금지 정책과 완전한 메시 인증 여부는 그대로다. 체형·손·범위의 최종 확인과 동일 FBX
파일만 개별 저장한다. 생성 포함 작업의 통합/v4는 지원하지 않는다.
[상세 계약과 검증](GENERATED_MANUAL_EXPORT.md).

## 동적 라이브러리 refine 복구 (2026-10-21)

추론의 `people[].refine_candidates`는 선택 후보별 기존 CandidateOut + candidate-camera-v2
바인딩이다. `pose_presentation.library_candidates`의 library_match와 pose_id·BVH 해시·
관절 해시·원래 검색 카메라가 같은 항목만 공개 후보의 `refineAllowed=true` 및 `camera`로
전달한다. 인물의 refineAllowed/refinableLimbs도 기존 추론 구조 정책을 따른다. 검색 confidence와
fallbackMode를 high/none으로 승격하지 않는다. preview 객체 자체의 refine_allowed는 계속 false다.

이 권한은 자동 release와 별개다. 기존 수동 선택·최종 확인·해시/격리 검사를 유지하면서
`POST /v1/analysis/jobs/:jobId/people/:personIndex/refine`을 호출할 수 있다. 원본을 재검증한 뒤
보관된 조정 BVH가 최종 미리보기와 FBX/BVH 저장에 사용된다. 조정본을 원본 해시와 다르다는
이유만으로 거절하지 않는다. 참고/생성/문장 직접 입력 및 바인딩 없는 구 결과는 보정하지 않는다.

`REFINE_FEATURE_ENABLED`의 코드 기본값과 예시는 true다. ECS 등의 명시적 false는 비상 스위치로
유지되므로 활성화 배포에서는 true로 설정해야 한다. 추론의 REFINE_ENABLED도 1이어야 한다.
배포 순서는 추론 → BFF → 클라이언트다. 과거 Job은 소급 승격하지 않으며 새로 분석해야 한다.
Converter 코드·모델·라이브러리 자산 변경은 필요 없다.


### 작업 기록·대시보드용 기본 인체 썸네일

- `GET /v1/pose-candidates/{poseId}/reference-thumbnail` — 기존 설치 인증 필요.
- `GET /v1/admin/review/pose-candidates/{poseId}/reference-thumbnail` — 기존 관리자 인증·검토 guard 적용.

선택 쿼리 `scope=full|half|bust|shoulder_head|head`로 미리보기 범위를 지정한다. 생략하면 기존과 같이 `full`이며, 잘못된 값은 400이다. 공용 포즈 라이브러리 자산만 읽는다. 등록/격리 검사를 통과한 BVH의 SHA를 서버가 직접 계산하고, 요청 범위와 일치하는 인체 포스터의 source·character·revision·PNG 해시를 검증한다. 다른 범위의 포스터나 `pose-only` 폴백은 거절한다. 성공·실패 모두 캐시를 저장하지 않으며 Converter·선택 변경·렌더 작업을 실행하지 않는다.

이 썸네일은 정면의 기본 인체 참고이며 선택 체형/손 또는 검색 시점을 표현하지 않는다. 대시보드 Job 상세의 후보는 러프에서 인식한 인물별 `outputScope.detected`에 맞춰 자동 표시한다. `half`와 `bust`는 기존 자동 출력 정책과 같이 팔을 포함하는 상반신(`half`), `shoulder_head`와 `head`는 해당 범위를 사용한다. 전신으로 인식했거나 감지 범위가 없으면 전신이다. 사용자가 고른 `selection`·`resolved`는 이 검토용 표시 범위를 바꾸지 않으며 수동 전환 버튼은 없다. 부분 범위 자산이 없으면 안내를 표시하고 전신으로 자동 대체하지 않는다. 갤러리 목록/확대는 전신 참고를 유지한다. 종전 시점별 `/thumbnail?view=...` API는 호환성을 위해 유지한다.

## 사용자 흐름 관측 (클라이언트 계측 v2, 운영 배포 전)

### 호환성 확인 및 전송

- 설치 인증으로 `GET /v1/events/capabilities` → `{ "journeyVersion": 2 }`.
- 현재 분석 응답의 `capabilities.analyticsJourney: true`도 같은 지원을 표시한다.
- 클라이언트는 capabilities가 확인된 서버에만 새 이벤트를 보낸다. 기존 서버는 모르는 이벤트 이름이 포함된 배치를 거절하므로, 실제 배포 시 **BFF를 먼저**, 호환성 확인 후 클라이언트를 배포한다. 이 변경 자체로 운영 배포를 실행하지 않는다.
- 전송은 기존 `POST /v1/events/batch`를 재사용한다. 기존 동의·소유권 검사, `eventId` 중복 방지, 철회 처리를 그대로 적용한다. 동의하지 않은 사용자에게 새 추적을 강제하지 않는다.
- 공통 허용 속성: `telemetryVersion: 2`, `sessionId`, 실행 중인 `appVersion`, `surface: app|bar`, 선택적 `attemptId`. 식별자는 최대 128자의 영숫자·하이픈·밑줄만 허용한다. 원본 이미지, 검색 문장, 로컬 경로, 자유 형식 오류 메시지를 전송하지 않는다.
- 기존 `results_viewed`, `candidate_selected`, `selection_confirmed`, `export_completed`, `export_failed`를 재사용한다.
- 추가 이벤트: `input_started`, `input_cancelled`, `input_failed`, `review_viewed`, `preparation_started`, `preparation_ready`, `preparation_failed`, `export_requested`, `export_cancelled`, `thumbnail_failed`.
- `export_completed.nativeDiskWrite: true`는 실제 네이티브 디스크 쓰기가 끝난 경우에만 설정한다. 서버 FBX 생성, 브라우저 모의 저장, 저장 창 열기는 해당하지 않는다.
- 파일 준비와 저장 시도는 각각 고유 `attemptId`를 쓴다. 같은 시도의 시작·종료는 동일 작업·세션·시도 식별자를 유지한다. `elapsedMs`는 0~86,400,000의 유한 숫자, 오류 `code`·`phase`는 코드형 문자열만 허용한다.
- `input_confirmed.inputAttemptId/inputId`, `results_viewed.inputId/source/entryPoint`는 입력 연결용이다. 현재 입력 집계는 연결 전환율이 아닌 이벤트 건수이며, 작업 코호트 분모와 섞지 않는다.

### 관리자 집계

`GET /v1/admin/journey?days=7&audience=all&idleMinutes=30`

기존 관리자 인증·접근 감사 및 `Cache-Control: private, no-store`를 따른다.

- `days`: 기존 제품 지표와 동일한 1~90일 정수.
- `audience`: `all|internal|unclassified`. 내부 표시가 없다는 이유만으로 외부 사용자로 분류하지 않는다. 개발자로 표시한 설치는 관리자 뷰가 늘 빼므로 이 API에서도 보이지 않는다.
- `idleMinutes`: 5~1440분 정수, 기본 30분. 이 값은 후속 기록 관찰 대기 시간이며 실제 이탈을 판정하는 값이 아니다.
- 기준 코호트: 응답 `window.from`~`window.to` 사이에 분석 요청이 생성된 작업. 이후 행동도 동일 종료 시점까지만 관측한다. 설치 수는 사람 수가 아니다.
- 반환: `window`, `totals`, `stages`, `transitions`, `outcomes`, `coverage`, `durations`, `audiences`, `inputs`, `segments`, `diagnostics`, `notes`.
- `stages`: 분석 요청·완료 → 결과 표시 → 후보 선택 → 사용 확정 → 저장 전 화면 → 파일 준비 완료 → 저장 요청 → 실제 파일 저장의 **독립 관측 건수**와 설치 수. 누락 단계가 있어도 뒤 단계 관측을 지우거나 앞 단계가 있었다고 추정하지 않는다.
- `transitions`: `reached`를 `advanced|waiting|noNextEvent|unobservable|failed|cancelled`로 분리한다. 병렬 준비 등으로 순서가 역전되거나 중간 계측이 누락된 경우 `unobservable`이다. `noNextEvent`는 관찰 시간이 지났지만 후속 기록이 없다는 의미이며 원인을 단정하지 않는다.
- `outcomes.saved`는 해당 작업에서 실제 저장에 한 번 이상 도달했음을 뜻한다. 이후 재저장 실패가 첫 성공을 취소하지 않는다. 그 외 작업은 마지막 관련 준비·저장 행동을 기준으로 실패·취소·대기·무후속 기록·관측 불가로 구분한다.
- `coverage`: 새 계측 버전 작업, 구형 이벤트만 있는 작업, 클라이언트 기록 없는 작업을 구분한다. 과거 기록을 소급 채우지 않으며 동의·전송 누락·구형 버전은 실제 이탈과 같지 않다.
- `durations`: 분석 시간과 첫 실제 저장까지의 시간, 동일 작업·세션·시도를 연결한 준비 및 저장 시간의 표본 수·중앙값·p90(ms). 대응 시작 이벤트가 없으면 시도 시간 표본에서 제외한다.
- `inputs`: 기간 내 입력 시작·취소·실패 이벤트 수와 설치 수. **이벤트 시각 기준 별도 분모**이며 작업 생성 코호트와 전환율로 비교하지 않는다.
- `segments`: 실제 이벤트의 앱 버전·전체 화면/플로팅 바별 작업·설치·저장 도달 작업 수. 여러 화면·버전에서 같은 작업을 열면 중복 포함될 수 있다.
- `diagnostics`: 썸네일·분석·준비·저장 실패 및 저장 취소 관측 작업 수와 이벤트 수.
- SQL은 기존 품질 열람 뷰를 사용하여 철회·삭제·관리자 범위 규칙을 유지한다. 원본이나 개별 설치/작업/세션 식별자는 집계 응답에 포함하지 않는다.
- 코호트가 10,000개 작업을 넘으면 조용히 일부만 집계하지 않고 400과 조회 기간 축소 안내를 반환한다.

검증: `src/admin/journey.test.ts`(관측 누락·상태 분리·분모·중앙값), `src/admin/journeyStore.test.ts`(PostgreSQL SQL·동일 시도 시간·내부 구분·실제 저장), `src/analytics/store.test.ts`(이벤트 허용 목록), 기존 `src/installations/qualityConsent.test.ts`(동의·철회·내부 제외 회귀), `src/ops/journeyDashboard.test.ts`(표시·요청·오류 처리).

### 기능 사용·구간 시간·재사용 확장 (`featureUsageVersion: 1`)

`GET /v1/events/capabilities`는 `{ journeyVersion: 2, featureUsageVersion: 1 }`를 반환한다. `feature_action`, `journey_exit`, `selection_failed`는 **featureUsageVersion 지원을 확인한 경우에만** 전송한다. 구형 journeyVersion 2 서버도 이 이름을 모를 수 있으므로 journeyVersion만으로 활성화하면 안 된다. 지원 확인이 네트워크 오류로 실패하면 미지원으로 단정하지 않는다.

허용 계약:

- `feature`: `hand_library|semantic_search|body_selection|body_custom|history|capture|file_input|clipboard|analysis|pose_selection|export`.
- `feature_action.action`: `exposure|open|search_started|search_completed|search_failed|cancelled|selected|applied|adjusted|reset|creation_started|saved|reused|failed|upload_started|upload_completed|upload_failed|preview_started|preview_completed|preview_failed`.
- 노출은 실제 표시된 사용 가능한 진입점에 기록한다. 선택·적용은 명시적 사용자 행동에만 기록한다. 자동 손 기본값이나 화면 재렌더를 수동 사용으로 세지 않는다. 조절 이벤트는 커밋된 조작 단위로 제한한다.
- `journey_exit.reason`: `back|home|close|cancel`. 실제 연결된 UI 동작만 기록하며 프로세스 종료·강제 종료를 추정하지 않는다. 명시적 뒤로가기 뒤 저장에 성공할 수 있으므로 이동 이벤트를 최종 이탈로 부르지 않는다.
- 공통 `errorCategory`: `server|network|permission|validation|client|unknown`, `httpStatus`: 정수 400~599, `osName`: `macos|windows|linux|unknown`, `source`: `capture|file|semantic|clipboard|history|unknown`. 취소는 실패 원인과 분리한다. 기존 서버 작업 source가 있으면 클라이언트의 unknown 값보다 우선한다.
- `searchOrdinal`: 1~100,000 정수. 재검색 여부는 `search_started.searchOrdinal > 1`로 관측한다. `search_completed.resultCount=0`은 성공 응답에 후보가 없는 경우이며 요청 실패와 다르다.
- 내보내기에 `usedHandLibrary|usedBodySelection|usedBodyCustom|fromHistory|fromSemanticSearch` 불리언을 허용한다. 실제 해당 작업의 기능 적용·재사용 이력이 있을 때만 true로 보고한다. 원본·검색어·사용자 체형 이름·수치·파일 경로·이미지 URL은 허용하지 않는다.
- 준비/저장/검색/업로드/미리보기의 시작·종료는 동일 `attemptId`와 `sessionId`를 유지한다. 업로드 및 문장 검색은 시작 시 jobId가 없어도 종료 때 서버 jobId가 생길 수 있으므로 이 두 종류의 시간 연결은 작업 ID 대신 설치·세션·시도를 사용한다.
- `preview_*`는 실제 이미지/모델 주소가 준비되어 로드를 시작한 시점부터 표시까지다. 파일 생성 전체 시간이 아니다. `phase=candidate_image|review_image|review_model`을 구분한다.

`/v1/admin/journey`의 기존 필드를 유지하고 `advanced`를 추가한다.

| 필드 | 집계 기준 |
|---|---|
| `featureUsage` | 기능·행동별 이벤트 수, 중복 제거 설치·작업 수 |
| `featureSummary` | 기능별 노출 설치, 사용 설치, 노출∩사용 설치, 적용 설치, 같은 작업에서 적용 후 저장한 설치, 화면별 관측. 전체 설치 수는 app/bar 합계가 아니라 다시 중복 제거한다 |
| `featureSummary.savedWithFeatureInstallations/Jobs` | 실제 네이티브 저장 보고의 기능 사용 플래그가 true인 설치·작업 수. 시간 연결 기반 `savedAfterApplyInstallations`와 구분한다 |
| `featureSegments` | 기능·행동·화면·OS·입력 방식·실행 버전별 비교. 동일 설치가 여러 행에 포함될 수 있다 |
| `failures` | 카테고리·코드·HTTP 상태·기능·단계·화면·OS·입력·버전. `origin=client_report`는 이벤트 시각, `origin=server_job`은 작업 코호트. 서버 ABANDONED는 사용자 이탈로 해석하지 않는다. 두 출처를 합하면 같은 오류를 중복 셀 수 있다 |
| `recovery` | 동일 시도 실패→성공, 시도 식별자가 없어 연결 불가인 실패, 실패 작업 수, 새 시도를 관측한 작업 수, 실패 이후 같은 작업에서 성공한 작업 수를 분리. 마지막 값은 같은 설정 복구의 증거가 아니다 |
| `stageOutcomes` | 작업의 가장 뒤 관측 단계와 저장 도달/실패/취소/대기/무후속/관측 불가를 화면·기능 맥락별로 집계. 맥락이 확인되지 않으면 unknown |
| `durationSegments` | 단계 또는 동일 시도 처리의 화면별 표본 수·누락 표본·중앙값·p90(ms). 분모 없는 화면은 0ms 대신 null |
| `activation` | 조회 기간의 새 설치 중 현재 동의가 유효하고 v2 활동이 관측된 설치 → 첫 관측 실제 저장 → 이후 다른 작업 시작/다른 작업 저장/같은 작업 재저장 구분 |
| `retention` | 같은 신규 관측 코호트의 최초 v2 활동일(KST) 기준 D1·D7. 해당 날짜가 완전히 지난 설치만 eligible. 앱 이벤트 재방문·분석 요청·실제 저장을 별도 집계 |
| `searchOutcomes` | 문장 검색 시도의 시작·완료·결과 0건·실패·취소·재검색. 동일 설치·세션·시도 중복 제거, 결과 수 누락 별도 표시 |
| `results` | 작업 코호트의 결과 표시 작업, 후보 0건이 관측된 작업, 후보 수 누락 작업, 썸네일 실패 작업, 후보 변경 행동 수 |
| `exits` | 실제 뒤로가기·홈·닫기·취소 행동. 최종 이탈이나 원인 확정이 아닌 이벤트 건수 |

시간 배열 `durations`에는 분석 및 첫 저장까지의 기존 시간, 모든 인접 단계 시간, 동일 시도 업로드·문장 검색·파일 준비·저장·미리보기 시간이 중복 없이 포함된다. `scope=job_cohort|consented_job_cohort|consented_event_time`을 함께 반환한다. 인접 단계는 실제 관측된 순서를 연결하며 재방문·설정 변경 시간이 포함될 수 있다. 서버 처리 구간의 화면 구분은 해당 작업의 `input_confirmed` 또는 실제 작업 접수를 기록한 `upload_completed`가 있는 경우에만 붙인다. 병렬 준비가 먼저 끝나거나 중간 이벤트가 없으면 누락 표본으로 남긴다.

`advanced`의 클라이언트·기능·재방문 집계는 기존 관리자 광역 열람 설정과 무관하게 **현재 유효한 동의의 이벤트·작업만** 대상으로 한다. 설치·이벤트·작업의 consent ID를 일치시키므로 철회 전 기록이 새 동의 코호트에 들어가지 않는다. 과거 미수집 기간을 채우지 않으며 첫 관측 저장을 생애 첫 저장으로 단정하지 않는다. 서버 기본 단계 표와 표본 수가 다를 수 있다.

이벤트 시각 기능 집계와 작업 생성 시각 코호트, 신규 설치 코호트는 서로 다른 분모이다. 자동으로 전체 사용자 사용률로 합치지 않는다. 현재 새 설치 관측 코호트의 전체 수집 가능 이력은 선택 기간 안에 있으므로 그 기간을 조회한다. 50,000개 이벤트 또는 이력 작업 한도를 넘으면 명시적으로 오류를 반환하고 기간을 줄이도록 안내한다. 일부 행만 반환하여 백분율을 왜곡하지 않는다.

추가 검증: `journeyAdvanced.test.ts`는 표면 중복 제거·노출 교집합·서버/클라 오류 분리·시도 및 재시도·새 설치 활성화·KST 완전 날짜·구간 누락·검색 0건을 검증한다. `journeyAdvancedStore.test.ts`는 실제 PostgreSQL SQL에서 동의 ID 교차·미동의·내부 범위·속성 최소 투영·조회 상한의 명시적 실패를 검증한다.


추가 의미 규칙:

- `results`는 작업별 가장 최근에 관측한 결과 화면을 사용한다. `partialZeroCandidateJobs`는 인물 중 일부만 후보가 0개인 작업, `zeroCandidateJobs`는 전체 후보 수가 0인 작업이다. 인물별 수가 없는 구형 이벤트는 `personCandidateCountMissingJobs`로 분리한다. `zeroCandidatePeople/observedPeople`는 이 인물별 수가 확인된 작업만의 합계다.
- `recovery.feature/surface`는 실패가 관측된 맥락이다. 이후 다른 화면에서 같은 작업을 성공해도 원래 실패 화면 기준에 표시한다. 분석 실패의 작업·시도 식별자가 없으면 연결 불가로 표시하며 다른 작업의 재분석을 복구라고 추정하지 않는다.
- `export_completed.writingElapsedMs`는 이미 다운로드·검증한 데이터를 base64로 직렬화하고 IPC를 거쳐 로컬 파일을 저장하는 클라이언트 처리 시간이다. 순수 디스크 I/O 시간이라고 부르지 않는다. 동일 설치·작업·세션·시도 중복 보고는 표본 한 개이며 시도 식별자가 없는 보고는 누락 표본으로 분리한다.


## 관리자 저장 커스텀 체형 조회

대시보드의 **커스텀 체형** 탭에서 현재 저장된 카드 목록과 조절값, 정면·측면·후면 미리보기를 조회한다. 읽기 전용이며 카드 수정·다운로드 작업 생성·Converter 호출을 하지 않는다.

| GET 경로 | 동작 |
|---|---|
| `/v1/admin/review/custom-bodies` | 설치별 저장 카드. `installationId`, `cursor`, `limit`(기본 20, 최대 50개 설치) 지원 |
| `/v1/admin/review/custom-bodies/:installationId/:cardId` | 현재 카드의 저장 수치·기본 모델·생성/수정 시각·미리보기 가능 여부 |
| `/v1/admin/review/custom-bodies/:installationId/:cardId/preview?revision=…&view=front` | 상세 응답의 revision에 대한 SVG. view는 front/side/back |

기존 관리자 헤더 인증과 품질 검토 활성화 가드·감사 기록을 사용한다. 현재 품질 검토 동의가 유효한 설치만 조회하며, 내부 설치 제외 설정과 철회·삭제 요청을 반영한다. 기간 필터 대신 **현재 저장 상태**를 조회한다. 관리자 광역 열람 설정으로도 이 동의 조건을 우회하지 않는다. 설치 ID는 사용자 실명이나 사람 수를 뜻하지 않는다.

미리보기는 현재 승인된 카탈로그의 기본 메시와 카드의 저장 수치를 사용한다. 과거 메시 자산의 스냅샷이나 사용자의 최종 포즈 FBX가 아니다. 현재 모델이 없거나 수치 범위·계산 버전이 호환되지 않으면 저장값과 불가 사유를 보여주며 기본 체형으로 대체하지 않는다. 저장된 원본 이미지나 별도 업로드 FBX를 수집하지 않는다.

앱의 수치 계산기를 `src/admin/bodyRuntime`에 고정된 소스와 함께 재사용한다. SOURCE.json에 클라이언트 커밋과 원본 체크섬을 기록하며 Blender 기준 소형 픽스처로 계산 일치를 검증한다. 파서의 record 스키마는 보안 수정된 Zod 4 API에 맞춰 문자열 키를 명시한다. 수치 계산은 변경하지 않는다. 자산 크기·SHA256·형식·원본 해시·규칙·프리셋을 확인한 뒤 메시를 계산한다. 모델 데이터 자체는 코드에 포함하지 않으며 BFF의 기존 카탈로그와 로컬 런타임 자산이 필요하다.

카드/자산 바인딩의 revision이 바뀌면 이전 미리보기를 거부한다. 생성 후에도 소유 카드와 동의 상태를 다시 확인한다. 응답은 private/no-store이고 토큰은 URL에 넣지 않는다. 브라우저는 인증 fetch 이후 Blob URL을 사용하고 닫을 때 해제한다. 서버 캐시는 메모리에만 최대 4개·120초, SVG당 8MiB이며 동시에 최대 2개를 계산한다. 새 DB 마이그레이션·S3 쓰기·운영 배포는 필요하지 않다.

### Refine v3 private shadow (default off)

`REFINE_V3_SHADOW=false` gates a server-only, bounded `refine-shadow-v1` envelope relay from inference analysis through private stored refine context back to inference `/refine`. It adds no public client request fields or refine permission. See [REFINE_V3_SHADOW.md](REFINE_V3_SHADOW.md) for limits and unsupported product integration.

## 최소 데스크톱 버전 (2026-10-27)

Standin **0.2.0 정식 이상**만 지원한다. `0.2.0-beta.*`는 미지원이다.
클라이언트는 매 요청에 실행 중인 빌드의 `X-App-Version`을 보낸다(CORS 허용).
설치 인증 후 분석·조회·refine·저장·모델·이벤트·체형 설정을 처리하기 전에 검사한다.
헤더가 없는 기존 앱은 설치 등록의 `app_version`으로 판정한다. 헤더가 있으면 저장된
버전보다 우선하므로 업데이트 후 재등록할 필요가 없다. 누락·잘못된 버전은 차단한다.
신규 `POST /v1/installations`도 본문의 `appVersion`과 제공된 헤더를 검사한다.

미지원 응답: HTTP **426**, `Cache-Control: no-store`.
```json
{"error":{"code":"UPDATE_REQUIRED","message":"Standin 0.2.0 이상으로 업데이트해야 사용할 수 있습니다.","details":{"minimumVersion":"0.2.0"},"requestId":"req_..."}}
```
`GET /v1/client-policy`는 설치 인증 없이 헤더 버전을 검사하고 지원되면
`{"minimumVersion":"0.2.0"}`을 반환한다. 기존 앱도 서버에서 차단되지만 이미 배포된
앱의 화면은 소급 변경되지 않는다. 신규 앱은 426을 받으면 업데이트 화면만 표시한다.
헬스·관리자·인증/OAuth 및 `DELETE /v1/installations/current/data`는 버전 차단 대상이 아니다.
업데이트 피드와 0.2.0 이상 설치 파일을 먼저 게시한 뒤 BFF를 배포한다.

## Session replay v1 (development/staging)

Replay-only flags default ON and `REPLAY_CONSENT_MODE=assumed` per the 2026-10-28 implementation
instruction. This does not change quality-consent evidence or historical analytics.
Production assumed collection/reads fail closed. Installation authentication, admin review
authentication and explicit withdrawal/deletion remain required. New recordings have a
30-day maximum retention; earlier source expiry, withdrawal and deletion take precedence.
Existing recordings keep their stored `expiresAt`.

- `POST /v1/replays`: versioned/idempotent session creation.
- `PUT /v1/replays/:id/streams/:window/chunks/:sequence`: SHA-256 validated JSON or bounded gzip/base64 events.
- `PUT /v1/replays/:id/assets/:hash`: private immutable image/font bytes with append-only snapshot/job bindings.
- `POST /v1/replays/:id/finish`: declare final sequences; complete vs incomplete manifest.
- `DELETE /v1/replays/:id`: remove own recording. `DELETE /v1/replays`: withdraw and purge own replay data.
- `GET /v1/admin/replays`: authorized filtered list; `nextBefore` is an opaque cursor.
- `GET /v1/admin/replays/facets`: authorized filter choices and counts for version, OS,
  surface, error, save state, recording state and installation audience. Each facet omits
  its own selected value while keeping the other filters. At most 100 choices per facet;
  `truncated` names any facet with additional choices.
- `GET /v1/admin/replays/:id/manifest`: stream descriptors, immutable assets, gaps and existing timeline.
- `GET /v1/admin/replays/:id/streams/:window/chunks/:sequence`: authenticated decoded events.
- `GET /v1/admin/replays/:id/assets/:hash`: authenticated binary, private/no-store, no presigned URL.
- Existing `/v1/admin/ops/dashboard`: actual bundled rrweb player, capture reconstruction, image comparison.

Exact requests/responses/errors/limits: [replay-contract.v1.json](replay-contract.v1.json).
Configuration, deletion scope, local real-BFF runner and playback boundaries:
[SESSION_REPLAY.md](SESSION_REPLAY.md). Infrastructure proposal: [REPLAY_INFRASTRUCTURE.md](REPLAY_INFRASTRUCTURE.md).

### Dedicated replay browser (2026-11-06)

The existing dashboard now exposes **리플레이** next to **운영**, with a recent-first
scrollable/draggable list, incremental loading and authenticated lazy image previews.
One `q` field searches replay, installation, app-session and linked job IDs by substring
(1–128 ASCII identifier characters). Version/OS/surface/status choices are separate tags.
The list and facets share the dashboard period and global developer-installation exclusion.
Default range is the last seven days; explicit `from`/`to` ranges are limited to 90 days.
List `limit` defaults to 50, is capped at 100, and the dashboard requests 18 at a time.
Keep `from`/`to` unchanged while following `nextBefore` to preserve pagination scope.
List items additionally include linked job IDs/count, surfaces, duration, error/save state
and an optional authenticated preview asset descriptor. Existing authorization, consent,
expiry, deletion and private/no-store asset guards still apply to both endpoints.
`#replay` opens the tab directly, and existing job/metric replay links use this tab.
Playback has a shared timeline, speed control and optional automatic window switching;
3D is still recorded image frames, not a reconstruction of unrecorded interaction.

## CSP 장면 metadata·부분 저장·입력 identity (2026-10-28)

기존 FBX binary와 scene-save-v1/v4 검수 계약을 유지하면서 `csp-scene-manifest-v1` prepare/metadata/release를 추가했습니다. 기본 통합도 v4와 독립적으로 prepare할 수 있습니다. 미선택 generation 후보는 job 전체를 차단하지 않으며 선택된 generation은 계속 차단합니다. 부분 저장은 누락 사유와 snapshot 확인 없이 release하지 않습니다.

result에 `sourceImage`(job에 묶인 원본명/SHA/크기)와 `capabilities.sceneAvailability`(기본/v4/metadata 가용 이유 및 후보별 사전 조건)를 추가합니다. polling/history의 `failure`는 같은 분석 phase/code/recovery를 전달하며 scene 오류 details.phase는 scene_prepare입니다. 기존 error/errorCode 필드는 보존합니다.

상세 wire 계약·호환성·새 CORS 헤더·카메라 unavailable 상태는 [CSP metadata 계약](csp-scene-manifest-v1.md), 읽기 전용 로그 점검과 설정 보존 제안은 [런타임 점검](csp-runtime-readiness-2026-10-28.md)을 따릅니다. 전체 scene-camera-v1 레시피 전달은 Converter의 artifact-bound metadata 계약을 기다리며 CSP 자동 적용/실제 가져오기는 미검증입니다.

## Scene camera metadata extension

Scene manifest requests may negotiate `cameraContractVersion=scene-camera-artifact-v1`. The artifact-bound available-camera shape and backwards compatibility are described in [scene-camera-transport-v1.md](scene-camera-transport-v1.md). One shared scene deadline covers prepare stages; this does not change `/analyze` deadlines.

### Replay deployment classification and review fixes (2026-10-31)

Missing `REPLAY_ENVIRONMENT` and `NODE_ENV` now classify as `unclassified`, so assumed
collection/read is denied. Set development explicitly for local use; the isolated launcher
already does so. Docker staging still requires `REPLAY_ENVIRONMENT=staging`.
The dashboard recognizes both body-shape `canvas_frame` and review-model `final` assets as
recorded 3D frames; this does not prove a saved FBX or a successful CSP import.

## Interactive pose operation v1 (opt-in real-model integration)

The installation-authenticated polling/cancel/model/export/file and auxiliary canvas-frame
routes are specified in [INTERACTIVE_STATE_V1.md](./INTERACTIVE_STATE_V1.md) and
[bff-http-contract-v1.json](./contracts/bff-http-contract-v1.json). The private Converter
HTTP transport, exact camera/frame bridge and verified recent hand-variant endpoint are
implemented. Static Top5 capability requires complete prebuilt candidate coverage; card
requests never run Blender. `INTERACTIVE_STATE_ENABLED` remains false by default and a
private service token is required. Refined interactive states require actual persisted
inference version/config/base hashes. Legacy verified FBX, static history/semantic lists
and scene contracts retain their established safety/release rules.

### 기본형 역할 메타데이터 (2026-11-04, 활성화 없음)

승인 체형 카탈로그는 자산별 `gender: male|female|child`, `role: default|previous_default|preset`, `order: nonnegative integer`를 선택적으로 선언할 수 있다. `body-options`와 `body-preferences.shapeEditable`에 그대로 전달하며, `/models`는 표시 이름·성별·role·order를 제공하고 실제 availability는 Converter 목록으로 결정한다. `/models.isDefault/defaultCharacterId`는 구 export용 `CONVERTER_CHARACTER_ID` 의미를 유지한다.

role이 있는 카탈로그의 공통 남성 폴백은 `defaultCharacterId`로 명시한 유일한 `gender=male,role=default` 자산이다. 기존 `male-base-*`는 `previous_default` 카드로 남고 새 ID/자산을 가리키도록 덮어쓰지 않는다. role 없는 카탈로그의 기존 남성 기본형 탐색 및 last_used/auto 정책은 유지한다. 작업 시작에 BodyRef를 고정하고, 과거 폴백 선택에 캡처 필드가 없더라도 저장된 BodyRef가 있으면 그 ID/해시/revision을 보존한다. 신규 자산 누락은 다른 BASE로 대체하지 않고 unavailable로 닫는다.

새 비율·실제 hash·기존형 보존·캐시/포스터·병행 PR 경계는 [통합 계약](BODY_DEFAULT_ROLLOUT_20261104.md)을 따른다. 이 코드 변경은 자산 승인이나 배포/활성화를 뜻하지 않는다.

### Final FBX appearance boundary (2026-11-06, scoped native v2 support)

The strict optional `appearance:{version:"fbx-outline-v1",width:0..2}` on interactive prepare, owned capability/head recovery, exact target-width support, separate base/outline proofs and final byte binding are documented in [OUTLINE_EXPORT_APPEARANCE.md](./OUTLINE_EXPORT_APPEARANCE.md). Current approved male/female defaults support full continuous0<width<=2 and cropped width2 under the live posed-FBX-import contract. BFF independently pins those targets; an upstream boolean alone cannot enable them. Omission/zero preserves legacy identity and bytes. Old opaque v1 remains rejected. `.clip`/CSP-internal posing are outside present scope; default flags remain off and this is not deployment.

### Final FBX skin extension (2026-11-06, default off)

Interactive prepare/head accept separate strict `skin:{version:"fbx-skin-v1",id:"default"|"gray-guide"|"flesh"|"flesh-guide"|"muscle"}`. Existing strict `fbx-outline-v1` is unchanged. Default/omission preserves legacy identity; nondefault skin binds approved asset identity and the complete current selection. The owned head adds `skinExport:{version,available,supportedIds}`; unsupported assets never silently fall back. When unavailable, the sibling `skinUnavailable:{code,outputScope?}` says why; `outputScope` (anything but `full`) means the cropped output scope can never take a skin, so clients offer the default skin rather than a retry. Base→skin→outline receipts and download SHA remain separate, and stale/cancelled results are fenced. See [SKIN_EXPORT.md](./SKIN_EXPORT.md) for exact scope and validation status. Approved current male/female full individual files support skin-only or exact outline2 combinations under pinned manifest1fb0fa38 and actual CSP import evidence. Owned operation skinPreview assets use exact compressed-UV and prebuilt2048 PNG hashes; final FBX retains the approved4096 image. Runtime flags remain default off; this does not deploy or enable skin globally.


### 체형 더보기 표시 설정 (2026-11-07)

GET `/v1/installations/current/body-preferences`는 `pickerVisibility: { hiddenPresetIds: string[], hiddenCardIds: string[] }`를 추가로 반환한다. 과거 설치의 기본값은 두 빈 배열(모두 표시)이다. PUT은 mode 변경 없이 pickerVisibility만 갱신할 수 있고, 기존 mode-only 클라이언트와 idempotency payload는 유지된다.

- 표시 설정은 설치별 기존 preferences JSON에 저장한다. 새 테이블이나 데이터 마이그레이션은 없다.
- preset ID 최대 256개, card ID 최대 48개. 중복·빈 ID·알 수 없는 키·잘못된 타입은 400이다.
- 동일 preferences revision·mutationId 규칙을 사용한다. 충돌은 409, 재전송은 기존 응답을 반환한다.
- 숨김은 카드 삭제·자동 추천·last_used·진행 중 인물 선택·FBX 허용 범위를 바꾸지 않는다. 실제 카드 삭제 시 그 카드의 숨김 ID만 정리한다.
- BFF를 먼저 배포한 뒤 해당 필드를 읽는 클라이언트를 배포한다. 구 BFF에는 새 클라이언트가 표시 체크를 노출하지 않는다.
- 클라의 CSP 실험용 중복 20종 제거는 제품 목록 정책이다. 계산 자산/카탈로그 ID를 폐기하지 않아 기존 카드와 작업의 원본 연결을 유지한다.

## Closed supporter access

When `ACCESS_GATE_ENABLED=true`, every installation-protected product request
requires an explicitly allowed operator installation or a redeemed, unrevoked
supporter code. Existing beta installations receive HTTP 403 with
`ACCESS_CODE_REQUIRED`. Quota exemptions and the dashboard's internal roster
do not grant access. Operators are explicitly configured through
`ACCESS_OPERATOR_INSTALLATIONS`.

Authenticated installation management remains available for access checks,
code redemption, optional-consent management and withdrawal/deletion.
Installation registration remains available so new supporters can redeem a code.

- `GET /v1/installations/current/access` returns
  `{required:boolean,allowed:boolean,role:"operator"|"supporter"|null,codeRegistered:boolean,showBetaEndedNotice:boolean}`.
- `POST /v1/installations/current/access/redeem` accepts `{code:string}`.
  Codes are atomically bound to one installation. Retrying on the same
  installation is idempotent. A used, revoked or invalid code returns
  `ACCESS_CODE_INVALID` (400), and 10 attempts per 10 minutes returns
  `ACCESS_CODE_RATE_LIMITED` (429).
- `SUPPORTER_ACCESS_ENABLED=false` denies supporter requests and redemption
  while retaining the explicitly configured operator installations.
- Status responses have `Cache-Control: private, no-store`.
  Every protected request rechecks the server's current state.

Codes have no automatic expiration in this release. Operators can revoke one
with `node scripts/access-codes.mjs revoke <code-id>` after a build. Issue
single-device codes with
`node scripts/access-codes.mjs issue <count> <private-output.json> [label]`.
Plaintext codes are written only to a new mode-0600 output file. The database
stores only SHA-256 digests. The role grants application use, independently
of dashboard administrator credentials.

Deploy the BFF and code-entry client, configure the explicit operator IDs,
then enable the gate in the deployment environment. The BFF and worker
workflow both preserve these environment settings on subsequent deployment.


The open-beta thank-you and code entry are separate client screens. Only
unredeemed installations whose server `created_at` is at or before the fixed
`OPEN_BETA_ENDED_AT` (ISO-8601 with timezone) see the thank-you, then continue
to code entry. New installations go directly to code entry. Missing/invalid
cutoffs never classify new installations as beta users. Freeze this value at
closure; do not move it forward with each deployment. A download that never
registered, or an installation whose local identity was reset, cannot be
identified as an old download from existing records.

Operators and active redeemed installations bypass both screens. Redeemed but
revoked/disabled installations receive an access-ended screen without code
reentry. Registration is checked on the server on launch and subsequent
requests; no local allow flag grants access. Old clients are denied by the same
server middleware without an update, but need the new client to display the
two-step UI and redeem codes. Unsupported old clients may receive the existing
update-required response first. Preview mode and public app updates remain
separate from installation-protected product APIs.

### Registered final FBX reuse diagnostics

`format=ready` continues preparing a job-owned `verified-fbx-v1` receipt. The
Converter may now resolve the exact final bytes from a private persistent cache
of server-registered library BVHs and catalog models. The BFF still validates
source/model/preview/shape/hand lineage and FBX hashes; source availability,
ownership, selected body/hand revisions and late-response fences run on every
request. No client cache path, cache key or safety assertion is accepted.

The optional `X-Standin-Final-Artifact-Origin: hit|miss` header describes the
Converter origin of the immutable bytes, retained with this job's review pair.
It is diagnostic, not a receipt or a statement about the current BFF memory hit.
A new job always gets a distinct review key even when its FBX bytes match. Ready
and download do not request an image; preview still renders those exact bytes
through `/render-final-preview`. Camera, output scope, mirror, numeric shape,
hand edits and server policy versions remain part of the Converter binding.
Refined/private BVHs outside its pinned library registry retain the normal
calculation and job-scoped artifact path. No client selection UI change is needed.

No deployment or shared S3 publication is part of this change. Cache population,
persistent-volume installation, input-registry pinning and complete library
coverage are separate operator work. The Converter preserves its existing
validation gates; a structural FBX receipt is not a complete body-collision
certificate.

Local reproduction (after building this checkout): start the server repository's
`scripts/serve_final_fbx_reuse_probe.py --forbid-conversion` with the populated
cache, matching environment and pinned library manifest, then run
`node scripts/verify-final-fbx-reuse.mjs <server-pilot-directory> [converter-url]`.
The job/owner store and confirmations are fixtures; the semantic presentation,
default body selection, routes, Converter HTTP, final FBX, PNG and hash/receipt
checks are real. Never deploy either probe. The matching server pilot report
records the measured sample and explicit ungenerated library coverage.

The matching Converter PR also starts automatic preparation on service startup
and when its server-owned default-model catalog changes. It warms both the exact
semantic front-reference camera and unbaked full-body form using original hands.
Until exact validation/registration completes, this BFF keeps the normal fallback
and the same owned review receipt checks. Its internal read-only
`/final-cache/prewarm-status` is operational diagnostics and is not forwarded as
a client trigger or safety authority. No BFF API/UI change is needed for watching
model changes. Future rollout must mount/configure the catalog, active library
and private cache; this PR update does not deploy them.

## RC4 staging refinement

Staging-only `REFINE_RELEASE_ENABLED=1` accepts `releaseVersion: "RC4"` on the
existing candidate refine POST. Ownership and exposed-candidate eligibility are
checked first. One stored original PNG is sent to the internal RC4 endpoint;
no client coordinates or manual conditions are accepted. Current RC4 supports
one depicted target and registered original assets only.

Accepted responses include `release` (version, FBX SHA, display GLB SHA,
`previewUrl`, camera). `exportUrl` points to the authenticated job-scoped
`/refine/release/fbx` route. The BFF verifies and persists both binary files before
claiming success. Downloads verify their stored SHA again and never redirect to
a worker handle. Off / older clients retain the existing BVH path.

The preview is baked from the verified final FBX, with camera applied separately.
The original RC4 mesh is used; body/hand/crop modifications must not be silently
applied afterward. A withheld RC4 response supplies no RC4 artifact. The existing
original candidate route remains available. An unavailable worker is an explicit
503; clients must not describe it as a successful RC4 correction.

Release objects use the existing installation/job S3 retention prefix. Production
activation is outside this PR. Staging live-call and download evidence remains a
separate release check, not implied by TypeScript or mock tests.


### Read-only selection skin overlays

Authenticated `GET /v1/analysis/jobs/:jobId/people/:personIndex/selection-skin-preview?candidateId=…&skin=<JSON>` returns `{baseSelectionHash,skinPreview}` for an approved non-default skin without preparing an interactive operation, running a solver or creating an FBX. The current owned/confirmed candidate, body, shape and selected hands are resolved using the same canonical selection checks as export. It grants no download permission.

The descriptor UV/texture URLs use `selection-skin-assets/:digest` and include `candidateId`, exact `skin` JSON, and mandatory `baseSelectionHash`. Every read rechecks owner, current base selection and approved model/UV/texture metadata; a stale body/pose/hand selection returns `409 PREVIEW_CHANGED`. Only approved UV/texture hashes are readable. Responses are `Cache-Control: private, no-store`, with `X-Skin-Asset-SHA256` and `X-Standin-Base-Selection-Hash` on binary assets. The client validates these plus existing mesh/UV compatibility before overlaying a retained 3D model. Operation changes caused only by appearance do not invalidate the base overlay. Final FBX generation, file verification and delivery authority remain separate and required.

Canonical `handChecksPassed` may explicitly be false when optional hand-quality screening was not run. `bodyAccepted` remains mandatory true; model, pose correspondence, source/hand selection identity and current-revision download checks are unchanged.


#### Pose/body-only interactive protocol opt-in

New clients send `X-Standin-Interactive-Protocol: pose-body-only-v1` on BFF requests. Only opt-in clients receive `interactivePreview.operations`, `interactiveState.available`, and `selectionPreview` capabilities. Old clients retain the verified final-FBX preview fallback; a cached interactive URL without the exact opt-in header returns `426 INTERACTIVE_PROTOCOL_REQUIRED` with an update instruction before any worker or asset processing. All new read-only overlay routes use the same protocol gate. The header is allowed by CORS and must not be forwarded to external signed URLs. No hand check is falsely marked passed to accommodate older schemas. Deploy the compatible client before enabling the new Converter runtime; existing clients lacking support cannot consume unchecked-hand packets.

The header is a comma-separated token list (exact, case-sensitive tokens; whitespace and empty items ignored). `pose-body-only-v1` stays required everywhere. The optional token `solved-state-binary-v2` (`X-Standin-Interactive-Protocol: pose-body-only-v1, solved-state-binary-v2`) lets an operation's `GET .../model` return the binary solved state (`application/vnd.standin.solved-pose-state-v2`). Unknown extra tokens are ignored. See [INTERACTIVE_STATE_V1.md](./INTERACTIVE_STATE_V1.md#binary-solved-state-standin-binary-f64le-v2).

## Interactive preparation polling recovery

A temporary 503 from `GET /v1/analysis/jobs/:jobId/people/:personIndex/interactive-state/:operationId` does not mean the accepted operation failed. Retain the ID/revision and retry the GET without creating or cancelling preparation. A 503 includes `Retry-After: 1`; a successful poll includes `Server-Timing: bff_poll;dur=<milliseconds>`. Ownership, current selection, expiry, and artifact integrity checks remain mandatory.

See [final export recovery](FINAL_EXPORT_RECOVERY.md) for retry bounds, BFF/Converter timing fields and production verification.

## Selected refinement progress (optional v1)

`POST /v1/analysis/jobs/:jobId/people/:personIndex/refine?progress=selected-refine-v1`
opts into `application/x-ndjson`. The original POST without the query still returns the
same JSON. Ownership, exposed candidate and refine eligibility are checked before streaming.
No capability or feature flag is enabled by this extension; search/Top5 never uses it.

Each line is one JSON event:

```json
{"type":"progress","jobId":"job_example","personIndex":0,"candidateId":"pose::front","phase":"refining"}
{"type":"progress","jobId":"job_example","personIndex":0,"candidateId":"pose::front","phase":"preparing"}
{"type":"result","status":200,"body":{"jobId":"job_example","personIndex":0,"candidateId":"pose::front","refined":false,"reasonCode":"no_gain","adjustedLimbs":[],"exportUrl":"...","thumbnailUrl":null}}
```

A `refining` event can also carry optional `target` with version
`selected-refine-target.v1`, positive original image `width`/`height`, a
`skeleton: {format:"coco17", coordinateSpace:"image-normalized", points:[17 nullable pairs]}`,
and `targetJoints` (unique COCO body indices). It contains stored observed refine input,
not optimizer iterations or accepted output. Legacy refine uses the same context sent
upstream; RC4 uses the earlier stored observed input as a reference, not a claim about
RC4's newly extracted skeleton or internal active joints. Only allowed arm elbows/wrists
and observed allowed leg knees/ankles are highlighted. Faces, missing/invalid/zero-score
points and unobserved lower legs are omitted. Original image dimensions must be known.
The source image is the owned original rough; these coordinates must never be painted
on a mannequin thumbnail. Missing/invalid target means no joint effect, not guessed
coordinates. `preparing` and result events have no target.

The target is constructed server-side after ownership/selection checks; client-supplied
coordinates or target fields have no authority. This extension changes no refine policy,
solver request, camera, result or export. It adds no model/render call.

`refining` brackets the real upstream `/refine` or opt-in RC4 `/refine/release` invocation,
after local policy/cache/context/input checks. It confirms BFF upstream execution, not
individual solver iterations, measured percentages or successful adjustment. `preparing`
starts when that invocation ends, before artifact persistence/download and preview work.
Cache hits, local skips and input failures emit no `refining` event. A successful terminal
response with `refined:false` keeps the original and preserves the actual reasonCode.
Errors after stream headers use a terminal result carrying the existing HTTP status/error
envelope. Missing terminal result is a transport failure, never success.

Clients must bind events to request job/person/candidate, abort obsolete selections and
ignore late data. Disconnecting the response cancels delivery; it does not assert that the
existing synchronous upstream computation has been cancelled. No progress state is added
to analysis jobs or persisted across users. Old BFF JSON is supported without guessing a
running refinement. Review BFF then client independently; deploy BFF first, then the client
when separately authorized. This PR does not deploy either service.
