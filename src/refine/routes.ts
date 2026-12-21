import { currentContext } from "../requestContext.js";
import { balance } from "../access/ledger.js";
import { releaseEnabled, runRelease, downloadRelease, downloadReleasePreview } from "./release.js";
// POST /v1/analysis/jobs/:jobId/people/:personIndex/refine — 선택 후보 refine 프록시.
// jobsRoutes 아래에 마운트된다(경로 prefix는 /v1/analysis/jobs).
import { candidateRefineAllowed, releaseCandidateAllowed } from "./eligibility.js";
import { loadRefineContext } from "./store.js";
import { selectedRefineTarget, type SelectedRefineObserver } from "./selected-target.js";
import { Hono } from "hono";
import type { AppEnv } from "../env.js";
import { errorEnvelope } from "../mapping.js";
import { getOwnedJob } from "../jobs/store.js";
import { validateExportCandidate } from "../analytics/store.js";
import {
  isRefineFailure,
  resolveRefinedThumbnail,
  runRefine,
} from "./service.js";

const defaults = {
  getOwnedJob,
  validateExportCandidate,
  runRefine,
  resolveRefinedThumbnail,
  loadRefineContext,
};
export function createRefineRoutes(overrides: Partial<typeof defaults> = {}) {
  const deps = { ...defaults, ...overrides };
  const refineRoutes = new Hono<AppEnv>();

  refineRoutes.post("/:jobId/people/:personIndex/refine", async (c) => {
    const jobId = c.req.param("jobId");
    const personIndex = Number(c.req.param("personIndex"));
    const installationId = c.get("installationId")!;
    const requestId = c.get("requestId");

    if (!Number.isInteger(personIndex) || personIndex < 0) {
      return c.json(
        errorEnvelope(
          "INVALID_INPUT",
          "personIndex가 올바르지 않습니다.",
          requestId,
        ),
        400,
      );
    }

    const body = (await c.req.json().catch(() => null)) as {
      candidateId?: unknown;
      deferPreview?: unknown;
      releaseVersion?: unknown;
    } | null;
    if (
      body?.deferPreview !== undefined &&
      typeof body.deferPreview !== "boolean"
    )
      return c.json(
        errorEnvelope(
          "INVALID_INPUT",
          "deferPreview must be boolean",
          requestId,
        ),
        400,
      );
    const candidateId = body?.candidateId;
    if (typeof candidateId !== "string" || candidateId.length === 0) {
      return c.json(
        errorEnvelope("INVALID_INPUT", "candidateId가 필요합니다.", requestId),
        400,
      );
    }

    // 1) 이 installation이 job에 접근할 수 있는가.
    const owned = await deps.getOwnedJob(jobId, installationId);
    if (!owned) {
      return c.json(
        errorEnvelope("NOT_FOUND", "unknown jobId", requestId),
        404,
      );
    }
    // 2) 그 인물에게 실제로 노출된 Top-5 후보인가.
    if (
      !(await deps.validateExportCandidate(
        installationId,
        jobId,
        personIndex,
        candidateId,
      ))
    ) {
      return c.json(
        errorEnvelope(
          "INVALID_SELECTION",
          "작업에서 노출된 후보가 아닙니다.",
          requestId,
        ),
        409,
      );
    }

    const selected = owned.result?.candidatesByPerson
      .find((p) => p.personIndex === personIndex)
      ?.candidates.find((p) => p.id === candidateId);
    const useRelease = releaseEnabled() && body?.releaseVersion === "RC4";
    const codeId=currentContext()?.codeId;
    if (useRelease && codeId && (await balance(codeId)).available<=0)
      return c.json(errorEnvelope("AI_TOKENS_EXHAUSTED","사용 가능한 토큰이 없습니다. 운영자에게 문의해 주세요.",c.get("requestId")),402);
    if (owned.result?.source === "semantic" || !(useRelease ? owned.result?.candidatesByPerson.length === 1 && releaseCandidateAllowed(selected) : candidateRefineAllowed(selected)))
      return c.json(
        errorEnvelope(
          "CANDIDATE_REFINE_FORBIDDEN",
          "검수용 후보는 자동 보정할 수 없습니다.",
          requestId,
        ),
        409,
      );
    // Opt-in response stream. Policy/ownership checks above stay ordinary HTTP errors.
    // No event is emitted for cached/skipped calls; only the upstream invocation emits refining.
    const execute = async (onProgress?: SelectedRefineObserver) => {
      if (useRelease) {
        if (!selected?.poseId) return c.json(errorEnvelope("INVALID_SELECTION","원본 포즈를 확인하지 못했습니다.",requestId),409);
        try {
          const context = onProgress ? await deps.loadRefineContext(jobId, personIndex).catch(() => undefined) : undefined;
          const release = await runRelease({installationId,jobId,personIndex,candidateId},
            onProgress ? phase => onProgress(phase, phase === "refining" ? context ?? undefined : undefined) : undefined);
          const record = release as {status:string; camera?:unknown; artifact_sha256?:string; version:string; selected?:string};
          if (record.status === "accepted") return c.json({jobId, personIndex, candidateId,
            refined:true, reasonCode:"rc4_accepted", adjustedLimbs:[], thumbnailUrl:null,
            exportUrl:`/v1/analysis/jobs/${encodeURIComponent(jobId)}/people/${personIndex}/refine/release/fbx?${new URLSearchParams({candidateId})}`,
            release:{...record,previewUrl:`/v1/analysis/jobs/${encodeURIComponent(jobId)}/people/${personIndex}/refine/release/preview?${new URLSearchParams({candidateId})}`},
          });
          return c.json({jobId,personIndex,candidateId,refined:false,reasonCode:"rc4_withheld",adjustedLimbs:[],thumbnailUrl:null,
            exportUrl:`/v1/pose-candidates/${encodeURIComponent(selected.poseId)}/export?${new URLSearchParams({jobId,personIndex:String(personIndex),candidateId})}`});
        } catch {
          return c.json(errorEnvelope("REFINE_RELEASE_UNAVAILABLE", "최종 보정 파일을 준비하지 못했습니다.",requestId),503);
        }
      }
      const outcome = await deps.runRefine({
        installationId,
        jobId,
        personIndex,
        candidateId,
        deferPreview: body?.deferPreview === true,
        onProgress,
      });
      if (isRefineFailure(outcome)) {
        return c.json(
          errorEnvelope(
            "INVALID_SELECTION",
            "작업에서 노출된 후보가 아닙니다.",
            requestId,
          ),
          409,
        );
      }

      // exportUrl은 기존 공개 export 경로 그대로다(BFF-06). 조정본이 있으면 그 URL이 조정본을,
      // 없으면 베이스를 준다 — 클라이언트는 어느 쪽인지 몰라도 같은 URL만 내려받으면 된다.
      const exportUrl =
        `/v1/pose-candidates/${encodeURIComponent(outcome.poseId)}/export?` +
        new URLSearchParams({
          jobId,
          personIndex: String(personIndex),
          candidateId,
        });

      // 미리보기는 별도 GET이다. 응답에 base64를 그대로 실으면 다인 컷에서 refine 응답이
      // 인물 수만큼 커지는데, 이 값은 화면에 한 번 그려지고 마는 그림이다.
      const thumbnailUrl = outcome.thumbnailAvailable
        ? `/v1/analysis/jobs/${encodeURIComponent(jobId)}/people/${personIndex}/refine/thumbnail?` +
          new URLSearchParams({ candidateId })
        : null;

      return c.json({
        jobId,
        personIndex,
        candidateId,
        refined: outcome.refined,
        reasonCode: outcome.reasonCode,
        adjustedLimbs: outcome.adjustedLimbs,
        exportUrl,
        thumbnailUrl,
      });
    };
    if (c.req.query("progress") !== "selected-refine-v1") return execute();
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let connected = true;
        const emit = (event: object) => {
          if (!connected) return;
          try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); }
          catch { connected = false; }
        };
        void (async () => {
          try {
            const response = await execute((phase, context) => emit({
              type: "progress", jobId, personIndex, candidateId, phase,
              ...(phase === "refining" ? { target: selectedRefineTarget(context, owned.inputWidth, owned.inputHeight) } : {}),
            }));
            emit({type: "result", status: response.status, body: await response.json()});
          } catch {
            emit({type: "result", status: 503, body: errorEnvelope(
              "REFINE_UNAVAILABLE", "포즈 조정을 완료하지 못했습니다.", requestId,
            )});
          } finally {
            try { controller.close(); } catch { /* disconnected client */ }
          }
        })();
      },
      // Disconnect stops delivery, never fabricates successful cancellation of upstream work.
      cancel() {},
    });
    return new Response(stream, {headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    }});
  });

  // GET /v1/analysis/jobs/:jobId/people/:personIndex/refine/thumbnail?candidateId=…
  // 저장 직전 확인 화면이 쓰는 미리보기 PNG(ADR-010). 조정본 BVH와 같은 소유권 검사를 거친다.
  refineRoutes.get(
    "/:jobId/people/:personIndex/refine/thumbnail",
    async (c) => {
      const jobId = c.req.param("jobId");
      const personIndex = Number(c.req.param("personIndex"));
      const installationId = c.get("installationId")!;
      const requestId = c.get("requestId");

      if (!Number.isInteger(personIndex) || personIndex < 0) {
        return c.json(
          errorEnvelope(
            "INVALID_INPUT",
            "personIndex가 올바르지 않습니다.",
            requestId,
          ),
          400,
        );
      }
      const candidateId = c.req.query("candidateId");
      if (!candidateId) {
        return c.json(
          errorEnvelope(
            "INVALID_INPUT",
            "candidateId가 필요합니다.",
            requestId,
          ),
          400,
        );
      }

      // POST와 같은 두 단계 검사. 미리보기는 사용자 입력에서 파생된 private artifact이므로
      // job 소유권만으로는 부족하고, 그 인물에게 실제로 노출된 후보여야 한다.
      if (!(await deps.getOwnedJob(jobId, installationId))) {
        return c.json(
          errorEnvelope("NOT_FOUND", "unknown jobId", requestId),
          404,
        );
      }
      if (
        !(await deps.validateExportCandidate(
          installationId,
          jobId,
          personIndex,
          candidateId,
        ))
      ) {
        return c.json(
          errorEnvelope(
            "INVALID_SELECTION",
            "작업에서 노출된 후보가 아닙니다.",
            requestId,
          ),
          409,
        );
      }

      const bytes = await deps.resolveRefinedThumbnail(
        jobId,
        personIndex,
        candidateId,
      );
      // 그림이 없는 것은 오류가 아니지만, 응답으로는 "없음"이어야 한다 — 빈 200을 주면
      // 클라이언트가 깨진 이미지를 그린다.
      if (!bytes) {
        return c.json(
          errorEnvelope("NOT_FOUND", "미리보기가 없습니다.", requestId),
          404,
        );
      }

      return new Response(bytes, {
        headers: {
          "Content-Type": "image/png",
          // 같은 (job, person, candidate)의 그림은 바뀌지 않는다 — 멱등 캐시가 그걸 보장한다.
          "Cache-Control": "private, max-age=86400",
        },
      });
    },
  );

  refineRoutes.get("/:jobId/people/:personIndex/refine/release/:artifact", async c=>{
    const jobId=c.req.param("jobId"),personIndex=Number(c.req.param("personIndex")),candidateId=c.req.query("candidateId")??"",installationId=c.get("installationId")!;
    if(!releaseEnabled() || !Number.isInteger(personIndex) || personIndex<0 || !candidateId ||
      !(await deps.getOwnedJob(jobId,installationId)) || !(await deps.validateExportCandidate(installationId,jobId,personIndex,candidateId)))return c.json({error:"NOT_FOUND"},404);
    const kind=c.req.param("artifact");if(kind!=="fbx" && kind!=="preview")return c.json({error:"NOT_FOUND"},404);
    const result=await (kind==="fbx"?downloadRelease:downloadReleasePreview)({installationId,jobId,personIndex,candidateId});
    if(!result)return c.json({error:"NOT_FOUND"},404);
    return new Response(result.bytes,{headers:{"Content-Type":kind==="fbx"?"application/octet-stream":"model/gltf-binary","Content-Disposition":kind==="fbx"?"attachment; filename=refined.fbx":"inline","Cache-Control":"private, no-store","X-Artifact-Sha256":kind==="fbx"?result.record.artifact_sha256:result.record.preview_sha256}});
  });
  return refineRoutes;
}
export const refineRoutes = createRefineRoutes();
