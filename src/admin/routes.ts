import { readMetaMarketing } from "./marketing.js";
import { campaignCountSummary } from "../marketingCounts.js";
import { marketingUsage, marketingUsageDetails } from "./marketingUsage.js";
import { journeySummary } from "./journeys.js";
import { blogAnalytics } from './blogAnalytics.js';
import { createCustomBodyRoutes } from "./customBodyRoutes.js";
import { journeyMetrics } from "./journeyStore.js";
import { createHumanThumbnailRoutes } from "../human-thumbnail.js";
import { randomUUID } from "node:crypto";
import { acquisitionSummary } from "../installations/acquisition.js";
import { Hono, type Context } from "hono";
import { config } from "../config.js";
import { execute, query, queryOne } from "../db.js";
import type { AppEnv } from "../env.js";
import { accessAdminRoutes } from "../access/admin.js";
import { qualityReviewGuard } from "./qualityAccess.js";
import { loadInput } from "../inputStorage.js";
import { getAnalysisFlag, setAnalysisEnabled } from "../limits/flags.js";
import { dailyWindow } from "../limits/policy.js";
import { currentUsage } from "../limits/store.js";
import { errorEnvelope } from "../mapping.js";
import { getInstallationSummary, listInstallations } from "../installations/store.js";
import { parseRosterQuery, toRosterPage } from "./installationList.js";
import { toAccuracy, toUsage } from "./quality.js";
import { toOverviewKpis } from "./overview.js";
import { overviewExtras } from "./overviewStore.js";
import { fillBuckets, parseTimeseriesQuery } from "./timeseries.js";
import { activityTimeseries } from "./timeseriesStore.js";
import { dailyAggregates } from "./qualityStore.js";
import { parseCutSummary, toReviewPeople, type AnalysisPersonRow } from "./reviewDetail.js";
import { ensureRefinedThumbnail } from "../refine/thumbnail.js";
import { resolveExportArtifact } from "../refine/service.js";
import { findRefinedArtifact } from "../refine/store.js";
import { convertBvhToFbx, ConverterError } from "../converter/client.js";

import { DEFAULT_REVIEWER, matchReviewer, parseReviewers } from "./reviewers.js";
import { parseWindowDays, toCohorts, toDropoff, toFunnel } from "./product.js";
import { toColumnHealth, toDistanceBuckets, toStageGaps } from "./instrumentation.js";
import { toFirstRunFunnel, toRetry } from "./adoption.js";
import { GAP_THRESHOLDS, toLibraryWeeks, toVlmPrompts } from "./library.js";
import { libraryWeekly, vlmPrompts } from "./libraryStore.js";
import {
  clientStageCounts,
  cohortCounts,
  dropoffSignals,
  funnelCounts,
  matchLevelSplit,
  noSelectionFeedback,
  rerunJobCount,
  columnHealth,
  serverStageCounts,
  distanceBuckets,
  firstRunFunnel,
  captureFailures,
  topCaptureFailures,
  attemptCurve,
  firstSelectionAttempt,
  rerunRatio,
} from "./productStore.js";
import { encodeCursor as encodeHistoryCursor, isInstallationId, parseHistoryQuery, toHistoryPage } from "../jobs/history.js";
import { listJobHistory, listRecentJobs } from "../jobs/store.js";
import { getPoseBvh, getPoseThumbnail, inferenceStatus, libraryFolders, listLibraryPoses } from "../inference.js";
import { buildActivity, buildStrips, kstDay, OUTCOME_LABELS, type OutcomeKey } from "./activity.js";
import { activityJobs, visitDays, visitStrips } from "./activityStore.js";
import { GALLERY_PAGE, parseGalleryQuery, parseGroup, STATUS_ORDER } from "./gallery.js";
import { galleryFolders, galleryItems } from "./galleryStore.js";
import { SEMANTIC_SOURCE, searchQueries, searchQueryOf } from "./searchQueries.js";
import {
  listInternalInstallations,
  setInternalInstallation,
} from "./internalInstallations.js";
import { notify } from "../notify.js";
import {
  GAP_EXPORT_PAGE_SIZE,
  GAP_EXPORT_SCHEMA_VERSION,
  RETENTION_HINT,
  decodeCursor,
  encodeCursor,
  exportSalt,
  parseExportDays,
  privacyProblems,
  startExport,
  toObservation,
  windowStart,
} from "./gapExport.js";
import { listGapObservations } from "./gapExportStore.js";
import { DASHBOARD_HTML } from "../ops/dashboard.js";
import {
  activeTasks,
  hourSeries,
  minuteSeries,
  topErrors,
  topRoutes,
  totals,
} from "../ops/store.js";

import { createAdminReplayRoutes } from "../replay/routes.js";
import { replayService } from "../replay/runtime.js";
import { readFile } from "node:fs/promises";

export const adminRoutes = new Hono<AppEnv>();

/**
 * 검토자 목록은 기동 시 한 번만 만든다. 시크릿은 Compose가 태스크를 띄울 때 주입하므로
 * 값을 바꾸면 어차피 재배포가 필요하다 — 요청마다 다시 파싱할 이유가 없다.
 */
const REVIEWERS = parseReviewers(config.betaReviewAdminToken);

/**
 * 대시보드만 쿼리스트링 토큰을 허용한다.
 *
 * 브라우저 주소창으로 여는 화면이라 헤더를 붙일 방법이 없다. 대신 페이지가 로드 즉시
 * history.replaceState로 토큰을 주소에서 지우고 sessionStorage로 옮긴다 — 히스토리와
 * 리퍼러에 남지 않는다. API(`/ops`)는 여전히 헤더만 받는다.
 */
const DASHBOARD_PATH = "/v1/admin/ops/dashboard";

adminRoutes.use("*", async (c, next) => {
  const supplied =
    c.req.header("X-Beta-Admin-Token") ??
    (c.req.path === DASHBOARD_PATH ? c.req.query("token") ?? "" : "");
  const reviewer = matchReviewer(REVIEWERS, supplied);
  if (!reviewer) {
    // 401이 아니라 404다 — 관리자 API가 존재한다는 사실 자체를 노출하지 않는다.
    return c.json(errorEnvelope("NOT_FOUND", "not found", c.get("requestId")), 404);
  }
  c.set("reviewer", reviewer);
  await next();
});

adminRoutes.use("*", qualityReviewGuard());
adminRoutes.use("/access-codes/*", async(c,next)=>{
  await audit(c,c.req.method==="POST" ? "manage_access_codes" : "read_access_codes");
  await next();
});
adminRoutes.route("/access-codes",accessAdminRoutes());
adminRoutes.route("/replays", createAdminReplayRoutes(replayService, async (reviewer, replayId, requestId) => {
  await execute(`INSERT INTO admin_access_audit(audit_id,reviewer,action,request_id,occurred_at,replay_id,installation_id)
    VALUES($1,$2,$3,$4,$5,$6,(SELECT installation_id FROM replay_sessions WHERE id=$6))`,
    [randomUUID(),reviewer,replayId?"replay_read":"replay_list",requestId??randomUUID(),new Date().toISOString(),replayId??null]);
}));
// Bundle contains trusted player code only; recorded DOM is never served as executable HTML.
adminRoutes.get("/replay-player.js", async c => {
  c.header("Cache-Control", "private, no-store");
  c.header("Content-Type", "application/javascript; charset=utf-8");
  return c.body(await readFile(new URL("../../dist/replay/player.bundle.js", import.meta.url)));
});
adminRoutes.route("/review/pose-candidates", createHumanThumbnailRoutes());
adminRoutes.route("/review/custom-bodies", createCustomBodyRoutes((c, action, installationId) => audit(c, action, { installationId })));

/**
 * 관리자 접근을 남긴다.
 *
 * 대상을 `jobId` 하나로 받지 않는 이유: 설치 단위 조회는 Job 하나를 여는 것보다 넓게
 * 본다(그 설치의 기록 전체가 목록에 뜬다). 대상 칸을 비워 두면 감사 로그만 봐서는
 * "누가 무엇을 열람했나"를 복원할 수 없다.
 */
async function audit(
  c: Context<AppEnv>,
  action: string,
  target: { jobId?: string | null; installationId?: string | null } = {},
): Promise<void> {
  await execute(
    `INSERT INTO admin_access_audit
      (audit_id, reviewer, action, job_id, installation_id, request_id, occurred_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      `audit_${randomUUID()}`,
      // 시크릿이 JSON이면 사람 이름, 단일 토큰이면 DEFAULT_REVIEWER가 들어온다.
      c.get("reviewer") ?? DEFAULT_REVIEWER,
      action,
      target.jobId ?? null,
      target.installationId ?? null,
      c.get("requestId"),
      new Date().toISOString(),
    ],
  );
}

// GET /v1/admin/ops/dashboard — 의존성 없는 정적 대시보드 한 장.
// 데이터는 담지 않는다. 화면이 열린 뒤 아래 /ops를 토큰 헤더로 호출해 채운다.
adminRoutes.get("/ops/dashboard", (c) => {
  c.header("Content-Security-Policy", "default-src 'self'; script-src 'self' blob: 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob:; connect-src 'self'; frame-src 'self' about:; object-src 'none'; base-uri 'none'; form-action 'none'");
  c.header("Referrer-Policy", "no-referrer");
  return c.html(DASHBOARD_HTML);
});

/**
 * GET /v1/admin/ops — 대시보드가 읽는 집계(계획 3단계).
 *
 * 합산은 전부 SQL에서 한다. 24시간이면 태스크당 1440행이라 앱으로 다 가져오면
 * 대시보드를 한 번 여는 비용이 서비스보다 커진다.
 */
adminRoutes.get("/ops", async (c) => {
  const now = Date.now();
  const hourAgo = new Date(now - 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const day = dailyWindow(now);

  const [
    bffMinutes, bffHours, bffTotals,
    inferenceTotals, errors, routes, tasks,
    flag, quotaUsed, inference, jobs,
  ] = await Promise.all([
    minuteSeries(hourAgo, "bff"),
    hourSeries(dayAgo, "bff"),
    totals(hourAgo, "bff"),
    totals(hourAgo, "inference"),
    topErrors(hourAgo),
    topRoutes(hourAgo),
    activeTasks(hourAgo),
    getAnalysisFlag(),
    currentUsage("global_day", "all", day),
    inferenceStatus(),
    query<{ status: string; count: string }>(
      `SELECT status, count(*)::text AS count FROM jobs
       WHERE created_at >= $1 GROUP BY status ORDER BY count(*) DESC`,
      [hourAgo],
    ),
  ]);

  return c.json({
    now: new Date(now).toISOString(),
    // 화면에 누구로 보고 있는지 띄운다. 토큰을 나눠 쓰던 습관이 남아 있으면
    // "내 이름으로 열람 기록이 남는다"는 사실이 눈에 보여야 한다.
    reviewer: c.get("reviewer") ?? DEFAULT_REVIEWER,
    inferenceHealthy: inference.healthy,
    // 추론이 떠 있는 포즈 라이브러리(manifest 버전). 옛 추론 서버면 null.
    inferenceLibrary: inference.library,
    analysisEnabled: flag.enabled,
    analysisReason: flag.reason,
    tasks,
    bff: { hour: bffTotals, minutes: bffMinutes, hours: bffHours },
    inference: { hour: inferenceTotals },
    topErrors: errors,
    topRoutes: routes,
    jobs: jobs.map((row) => ({ key: row.status, count: Number(row.count) })),
    quota: { day: day.key, used: quotaUsed, limit: config.quotaGlobalDaily },
  });
});

// GET /v1/admin/flags — 현재 운영 스위치와 오늘 전체 사용량.
adminRoutes.get("/flags", async (c) => {
  const day = dailyWindow(Date.now());
  const flag = await getAnalysisFlag();
  return c.json({
    analysisEnabled: flag.enabled,
    reason: flag.reason,
    updatedAt: flag.updatedAt,
    globalDaily: {
      day: day.key,
      used: await currentUsage("global_day", "all", day),
      limit: config.quotaGlobalDaily,
    },
  });
});

/**
 * PUT /v1/admin/flags/analysis_enabled — 분석 즉시 중단·재개(kill switch).
 * 다른 태스크에는 캐시 TTL(5초) 안에 전파된다.
 */
adminRoutes.put("/flags/analysis_enabled", async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.enabled !== "boolean") {
    return c.json(
      errorEnvelope("INVALID_INPUT", "enabled(boolean)이 필요합니다.", c.get("requestId")),
      400,
    );
  }
  const reason =
    typeof body.reason === "string" && body.reason.length > 0 && body.reason.length <= 256
      ? body.reason
      : null;
  const flag = await setAnalysisEnabled(body.enabled, reason);
  await audit(c, body.enabled ? "resume_analysis" : "pause_analysis");
  return c.json({
    analysisEnabled: flag.enabled,
    reason: flag.reason,
    updatedAt: flag.updatedAt,
    propagationSeconds: 5,
  });
});

/**
 * GET /v1/admin/internal-installations — 개발자 설치 목록.
 *
 * 표시된 설치는 목록·숫자·모아 보기에서 늘 빠진다(뷰가 거른다).
 */
adminRoutes.get("/internal-installations", async (c) => {
  return c.json({ items: await listInternalInstallations() });
});

/** PUT /v1/admin/internal-installations/:id — body {internal:boolean, label?:string}. 개발자 설치 표시·해제. */
adminRoutes.put("/internal-installations/:id", async (c) => {
  const installationId = c.req.param("id");
  if (!isInstallationId(installationId)) {
    return c.json(errorEnvelope("INVALID_INPUT", "installationId가 올바르지 않습니다.", c.get("requestId")), 400);
  }
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.internal !== "boolean") {
    return c.json(errorEnvelope("INVALID_INPUT", "internal(boolean)이 필요합니다.", c.get("requestId")), 400);
  }
  const label = typeof body.label === "string" && body.label.length > 0 && body.label.length <= 64 ? body.label : null;
  await setInternalInstallation(installationId, body.internal, label);
  await audit(c, body.internal ? "mark_internal_installation" : "unmark_internal_installation", { installationId });
  return c.json({ installationId, internal: body.internal });
});

/**
 * GET /v1/admin/product — 제품 지표(퍼널 · 코호트 · 이탈 신호).
 *
 * 위쪽 `/ops`가 "서비스가 지금 살아 있나"를 답한다면 여기는 "제품이 자라고 있나"를
 * 답한다. 셋을 한 응답에 담는 이유는 화면에서 이어 읽히기 때문이다 — 퍼널에서 어디가
 * 새는지 보고, 코호트에서 누가 거기 멈췄는지 세고, 신호에서 그들이 무엇이 달랐는지로
 * 내려간다. 따로 부르면 세 번 왕복하면서 기간이 어긋날 수 있다.
 */
/**
 * GET /v1/admin/overview?days=7 — 대시보드 첫 화면의 KPI 띠와 추이.
 *
 * `/product`는 블록이 많아 무겁고 "불러오기"를 눌러야 뜬다. 첫 화면은 열자마자 핵심
 * 숫자가 보여야 하므로 가벼운 질의만 따로 둔다. 퍼널 집계는 `/product`와 같은 함수를
 * 재사용한다 — 같은 숫자를 두 군데서 다르게 세지 않는다.
 *
 * KPI는 원본을 바로 세서 오늘이 들어간다. 추이는 일별 집계라 어제까지다.
 */
/**
 * GET /v1/admin/timeseries?range=24h&bucket=1h — 시간대별 활동.
 *
 * 구간마다 들어온 설치 수, 분석 Job(시작·완료·실패), 다운로드 수. 빈 구간은 0으로 채워
 * 시간축이 끊기지 않게 한다. 구간은 KST 자정에 맞춘다. 숫자뿐이라 개인 정보는 없다.
 */
adminRoutes.get("/timeseries", async (c) => {
  const parsed = parseTimeseriesQuery({ range: c.req.query("range"), bucket: c.req.query("bucket") });
  if (!parsed.ok) {
    return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  }
  const now = Date.now();
  const rows = await activityTimeseries(parsed.query, now);
  await audit(c, "review_timeseries", {});
  return c.json({
    range: parsed.query.range,
    bucket: parsed.query.bucket,
    bucketSeconds: parsed.query.bucketSeconds,
    timezone: "Asia/Seoul",
    points: fillBuckets(rows, Math.floor(now / 1000), parsed.query),
  });
});

adminRoutes.get("/overview", async (c) => {
  const parsed = parseWindowDays(c.req.query("days"));
  if (!parsed.ok) {
    return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  }
  const { days } = parsed;
  const [funnelRow, extras, daily] = await Promise.all([
    funnelCounts(days),
    overviewExtras(days),
    dailyAggregates(days),
  ]);
  const accuracy = toAccuracy(daily);
  const usage = toUsage(daily, funnelRow.active_installations, days);
  await audit(c, "review_overview", {});
  return c.json({
    windowDays: days,
    since: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
    kpis: toOverviewKpis(funnelRow, extras),
    trends: {
      selection: accuracy.trend,
      usage: usage.trend,
      days: accuracy.days,
    },
  });
});

adminRoutes.get("/journey", async (c) => {
  const parsed = parseWindowDays(c.req.query("days"));
  const audience = c.req.query("audience") ?? "all";
  const rawIdle = c.req.query("idleMinutes") ?? "30";
  const idleMinutes = Number(rawIdle);
  if (!parsed.ok || !["all", "internal", "unclassified"].includes(audience) ||
      !/^\d+$/.test(rawIdle) || !Number.isInteger(idleMinutes) || idleMinutes < 5 || idleMinutes > 1440) {
    return c.json(errorEnvelope("INVALID_INPUT", "기간·대상·관찰 대기 시간을 확인해 주세요.", c.get("requestId")), 400);
  }
  const to = new Date().toISOString();
  const from = new Date(Date.parse(to) - parsed.days * 86400000).toISOString();
  try {
    const result = await journeyMetrics({from,to,days:parsed.days,idleMinutes,audience});
    await audit(c, "review_journey_metrics", {});
    return c.json(result);
  } catch (error) {
    if (error instanceof Error && ["JOURNEY_WINDOW_TOO_LARGE","JOURNEY_HISTORY_TOO_LARGE"].includes(error.message)) {
      return c.json(errorEnvelope("INVALID_INPUT", "작업이 많습니다. 조회 기간을 줄여 주세요.", c.get("requestId")), 400);
    }
    throw error;
  }
});

adminRoutes.get("/marketing", async (c) => {
  const parsed = parseWindowDays(c.req.query("days"));
  if (!parsed.ok) return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  const queriedAt = new Date().toISOString();
  const [acquisition, meta, usage, campaignCounts, usageDetails, journeys, blog] = await Promise.all([
    acquisitionSummary(parsed.days), readMetaMarketing(parsed.days), marketingUsage(parsed.days, queriedAt), campaignCountSummary(parsed.days, Date.parse(queriedAt)),
    marketingUsageDetails(parsed.days, queriedAt).catch(() => null),
    journeySummary(parsed.days, queriedAt).catch(() => null),
    blogAnalytics(parsed.days, queriedAt).catch(() => null),
  ]);
  await audit(c, "review_marketing_journeys", {});
  return c.json({ windowDays: parsed.days, queriedAt,
    since: new Date(Date.parse(queriedAt) - parsed.days * 86400000).toISOString(), acquisition, meta, usage, campaignCounts, usageDetails, journeys, blog });
});

adminRoutes.get("/product", async (c) => {
  const parsed = parseWindowDays(c.req.query("days"));
  if (!parsed.ok) {
    return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  }
  const { days } = parsed;
  const acquisition = await acquisitionSummary(days);
  const [
    funnelRow, clientStages, cohortRow, signals, levels, feedback, rerunJobs,
    columns, serverStages, buckets,
  ] = await Promise.all([
    funnelCounts(days),
    clientStageCounts(days),
    cohortCounts(days),
    dropoffSignals(days),
    matchLevelSplit(days),
    noSelectionFeedback(days),
    rerunJobCount(days),
    columnHealth(days),
    serverStageCounts(days),
    distanceBuckets(days),
  ]);

  const [firstRun, captures, topCaptures, curve, firstSelection, reruns] = await Promise.all([
    firstRunFunnel(days),
    captureFailures(days),
    topCaptureFailures(days),
    attemptCurve(days),
    firstSelectionAttempt(days),
    rerunRatio(days),
  ]);
  const [libraryWeeks, prompts, daily] = await Promise.all([
    libraryWeekly(days), vlmPrompts(days), dailyAggregates(days),
  ]);

  const clientByName: Record<string, number> = {};
  for (const stage of clientStages) clientByName[stage.event_name] = stage.events;

  await audit(c, "review_product_metrics", {});
  return c.json({
    acquisition,
    windowDays: days,
    since: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
    // 정확도·사용률은 일별 집계에서 온다. 그 표에는 **오늘이 없다**(하루가 끝나야 넣는다).
    accuracy: toAccuracy(daily),
    usage: toUsage(daily, funnelRow.active_installations, days),
    funnel: toFunnel(funnelRow),
    jobsFailed: funnelRow.jobs_failed,
    clientStages: clientStages.map((stage) => ({
      event: stage.event_name,
      events: stage.events,
      installations: stage.installations,
    })),
    cohorts: toCohorts(cohortRow),
    dropoff: toDropoff(signals, levels, feedback, rerunJobs),
    /**
     * 지표를 믿어도 되는지부터 보여 준다. 2026-09-13에 `rerank_score`가 전부 비어
     * 있는 것을 눈으로 찾느라 한참 걸렸는데, 그 사실이 화면에 있었으면 바로 끝났다.
     */
    instrumentation: {
      columns: toColumnHealth(columns),
      stageGaps: toStageGaps(serverStages, clientByName),
      distanceBuckets: toDistanceBuckets(buckets),
    },
    /** ① 설치하고 첫 러프까지. 퍼널의 가장 큰 구멍이 여기다. */
    firstRun: {
      ...toFirstRunFunnel(firstRun),
      captureFailures: captures.map((row) => ({
        code: row.code ?? "(코드 없음)",
        events: row.events,
        installations: row.installations,
      })),
      // 한 사람이 계속 막힌 것과 여러 사람이 한 번씩 막힌 것은 대응이 다르다.
      topFailingInstalls: topCaptures.map((row) => ({
        installationId: row.installation_id,
        events: row.events,
      })),
    },
    /** ② 몇 번째에 건지나. */
    retry: toRetry(curve, firstSelection, reruns.reruns, reruns.jobs),
    /**
     * ⑥ 라이브러리 버전별 공백. 포즈를 더한 뒤 맞는 포즈가 없던 인물이 실제로 줄었는지 본다.
     * 경계는 Standin-server pose_gaps와 같다(GAP_THRESHOLDS).
     */
    library: { thresholds: GAP_THRESHOLDS, weeks: toLibraryWeeks(libraryWeeks) },
    /** ⑦ VLM 프롬프트 버전별 route·인원수 일치·인물 태그 채움. 프롬프트를 바꾼 뒤 이상을 본다. */
    vlm: { prompts: toVlmPrompts(prompts) },
  });
});

/**
 * GET /v1/admin/review/installations — 설치 명부.
 *
 * 아래 작업 기록 조회는 설치 id를 이미 알아야 쓴다. id를 처음 얻을 길이 S3 prefix를
 * 훑는 것뿐이었는데, 어떤 설치가 있는지 알자고 사용자 원본 이미지 버킷을 여는 것은
 * 접근 범위가 과하다. 최근 접속 순으로 명부를 준다.
 *
 * Job 수·실패 수를 함께 실어 "누구를 열어 볼지"를 이 목록에서 정할 수 있게 한다.
 * 여기서 한 번 더 좁히지 않으면 운영자가 설치를 하나씩 열어 보게 된다.
 */
adminRoutes.get("/review/installations", async (c) => {
  const parsed = parseRosterQuery({
    limit: c.req.query("limit"),
    cursor: c.req.query("cursor"),
    activeOnly: c.req.query("activeOnly"),
  });
  if (!parsed.ok) {
    return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  }
  const rows = await listInstallations(parsed.query);
  await audit(c, "review_installation_list", {});
  return c.json(toRosterPage(rows, parsed.query.limit));
});

/**
 * GET /v1/admin/review/installations/:id/jobs — 설치 하나의 작업 기록.
 *
 * 이 목록이 없으면 아래 `/review/jobs/:id`를 쓰기 위해 jobId를 이미 알고 있어야 한다.
 * PostgreSQL는 isolated 서브넷이라 직접 질의할 수 없으므로, jobId를 모르는 운영자에게 남는
 * 길은 컨테이너 로그·디스코드 알림·S3 prefix를 뒤지는 것뿐이었다. 어떤 설치가 무엇을
 * 돌렸고 무엇이 실패했는지 보려고 원본 이미지 버킷을 여는 것은 접근 범위가 과하다.
 *
 * 응답의 items는 사용자용 `GET /v1/analysis/jobs`와 **같은 모양**이다(`listJobHistory`를
 * 그대로 쓴다). 검토자가 사용자와 다른 화면을 보면 "사용자에게 지금 뭐가 보이나"를
 * 판단할 수 없다. 두 가지만 알아 두면 된다.
 *
 * - `thumbnailUrl`은 설치 토큰이 필요한 경로다. 관리자 토큰으로는 열리지 않는다.
 * - 원본 러프는 목록에 싣지 않는다. `inputAvailable`이 true인 Job을 아래 상세로 열면
 *   동의를 다시 확인하는 인증 경로가 나온다. 목록에 원본을 달면 한 번의 조회가 그 설치의 사진
 *   전부를 한꺼번에 꺼내는 열쇠가 된다.
 */
adminRoutes.get("/review/installations/:id/jobs", async (c) => {
  const installationId = c.req.param("id");
  if (!isInstallationId(installationId)) {
    return c.json(
      errorEnvelope("INVALID_INPUT", "installationId 형식이 아닙니다.", c.get("requestId")),
      400,
    );
  }
  const parsed = parseHistoryQuery({
    limit: c.req.query("limit"),
    cursor: c.req.query("cursor"),
    status: c.req.query("status"),
  });
  if (!parsed.ok) {
    return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  }

  // 없는 설치와 "기록이 0건인 설치"를 구분한다. 빈 배열만 돌려주면 운영자는 id를 잘못
  // 옮겨 적은 것인지 정말 아무것도 안 돌린 것인지 알 수 없다.
  const installation = await getInstallationSummary(installationId);
  if (!installation) {
    return c.json(errorEnvelope("NOT_FOUND", "unknown installationId", c.get("requestId")), 404);
  }

  const rows = await listJobHistory(installationId, parsed.query, true);
  const page = toHistoryPage(rows, parsed.query.limit);
  const queries = await searchQueries(semanticIds(page.items));
  await audit(c, "review_installation_jobs", { installationId });
  return c.json({
    installation,
    ...page,
    items: page.items.map((item) => ({ ...item, searchQuery: queries.get(item.jobId) ?? null })),
  });
});

/**
 * GET /v1/admin/review/jobs — 설치를 가리지 않은 최근 Job 목록.
 *
 * 이게 없으면 운영자는 "방금 들어온 분석"을 보려고 설치 명부부터 열어 id를 옮겨 적어야
 * 했다. 정렬·커서·status 필터는 설치별 목록과 같은 규칙을 쓴다.
 *
 * 응답에 서명 URL은 없다. 목록 한 번이 사진 여러 장을 한꺼번에 여는 열쇠가 되지 않게
 * 하는 기존 방침 그대로이고, 원본은 상세(`/review/jobs/:id`)에서 한 건씩 연다.
 */
adminRoutes.get("/review/jobs", async (c) => {
  const parsed = parseHistoryQuery({
    limit: c.req.query("limit"),
    cursor: c.req.query("cursor"),
    status: c.req.query("status"),
  });
  if (!parsed.ok) {
    return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  }
  const scope = c.req.query("scope");
  if (scope !== undefined && scope !== "users" && scope !== "developer") {
    return c.json(errorEnvelope("INVALID_INPUT", "scope는 users 또는 developer여야 합니다.", c.get("requestId")), 400);
  }
  const rows = await listRecentJobs(parsed.query, scope);
  const page = toHistoryPage(rows, parsed.query.limit);
  const installationByJob = new Map(rows.map((row) => [row.id, row.installation_id]));
  const developerLabelByJob = new Map(rows.map((row) => [row.id, row.developer_label]));
  const queries = await searchQueries(semanticIds(page.items));
  await audit(c, "review_recent_jobs", {});
  return c.json({
    ...page,
    items: page.items.map((item) => ({
      ...item,
      installationId: installationByJob.get(item.jobId) ?? null,
      developerLabel: developerLabelByJob.get(item.jobId) ?? null,
      searchQuery: queries.get(item.jobId) ?? null,
    })),
  });
});

/** 목록에 올라간 텍스트 검색 Job의 id. 이것만 검색어를 꺼낸다. */
function semanticIds(items: Array<{ jobId: string; source: string | null }>): string[] {
  return items.filter((item) => item.source === SEMANTIC_SOURCE).map((item) => item.jobId);
}

/** `/review/jobs/:id/refined/:personIndex/...`의 경로 검사. 틀리면 null. */
function refinedTarget(c: Context<AppEnv>): { jobId: string; personIndex: number; candidateId: string } | null {
  const jobId = c.req.param("id") ?? "";
  const personIndex = Number(c.req.param("personIndex"));
  const candidateId = c.req.query("candidateId") ?? "";
  if (!/^job_[0-9a-f-]{36}$/.test(jobId)) return null;
  if (!Number.isInteger(personIndex) || personIndex < 0 || personIndex > 99) return null;
  if (candidateId.length === 0 || candidateId.length > 200) return null;
  return { jobId, personIndex, candidateId };
}

/**
 * GET /v1/admin/review/jobs/:id/refined/:personIndex/thumbnail?candidateId= — 조정본 미리보기.
 *
 * 저장된 미리보기가 있으면 그것을, 없으면 그 자리에서 그려 저장한 뒤 돌려준다. refine이
 * 미리보기 없이 끝나도록 바뀌었으므로(추론이 그리면 5초 상한을 넘긴다) 처음 한 번은 여기서
 * 그려진다. 전환기가 한 번에 한 건만 처리해 처음엔 수십 초 걸릴 수 있다.
 */
adminRoutes.get("/review/jobs/:id/refined/:personIndex/thumbnail", async (c) => {
  const target = refinedTarget(c);
  if (!target) {
    return c.json(errorEnvelope("INVALID_INPUT", "jobId·personIndex·candidateId가 올바르지 않습니다.", c.get("requestId")), 400);
  }
  const png = await ensureRefinedThumbnail(target.jobId, target.personIndex, target.candidateId);
  await audit(c, "review_refined_thumbnail", { jobId: target.jobId });
  if (!png) {
    return c.json(errorEnvelope("NOT_FOUND", "그릴 조정본이 없습니다.", c.get("requestId")), 404);
  }
  return new Response(png, {
    status: 200,
    // 관리자 화면 전용이고 그 사이 다시 그려질 수 있다. 캐시에 남기지 않는다.
    headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" },
  });
});

/**
 * GET /v1/admin/review/jobs/:id/refined/:personIndex/fbx?candidateId= — 조정본 FBX.
 *
 * 조정본이 있으면 그것을, 없거나 만료됐으면 라이브러리 원본 포즈를 FBX로 바꾼다. 어느 쪽이
 * 나갔는지는 `X-Standin-Variant`로 알린다. FBX는 저장해 두지 않고 매번 전환기가 만든다.
 */
adminRoutes.get("/review/jobs/:id/refined/:personIndex/fbx", async (c) => {
  const target = refinedTarget(c);
  if (!target) {
    return c.json(errorEnvelope("INVALID_INPUT", "jobId·personIndex·candidateId가 올바르지 않습니다.", c.get("requestId")), 400);
  }
  const artifact = await findRefinedArtifact(target.jobId, target.personIndex, target.candidateId);
  if (!artifact) {
    return c.json(errorEnvelope("NOT_FOUND", "refine 기록이 없습니다.", c.get("requestId")), 404);
  }
  const resolved = await resolveExportArtifact(target.jobId, target.personIndex, target.candidateId);
  let bvh: Uint8Array;
  if (resolved.variant === "refined") {
    bvh = resolved.bytes;
  } else {
    const res = await getPoseBvh(artifact.poseId);
    if (!res.ok) {
      return c.json(errorEnvelope("NOT_FOUND", "원본 포즈를 찾을 수 없습니다.", c.get("requestId")), 404);
    }
    bvh = new Uint8Array(await res.arrayBuffer());
  }
  try {
    const result = await convertBvhToFbx({ bvhBytes: bvh, fileName: "admin-export.bvh" });
    await audit(c, "review_refined_fbx", { jobId: target.jobId });
    const safePose = artifact.poseId.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 60);
    return new Response(result.fbx, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${target.jobId}-p${target.personIndex}-${safePose}.fbx"`,
        "Cache-Control": "private, no-store",
        "X-Standin-Variant": resolved.variant,
      },
    });
  } catch (error) {
    const code = error instanceof ConverterError ? error.code : "CONVERTER_UNAVAILABLE";
    return c.json(errorEnvelope(code, "FBX 변환에 실패했습니다.", c.get("requestId")), 502);
  }
});

// ── 사용자(설치)별 활동 ─────────────────────────────────────

const ACTIVITY_DAYS = 14;
const STRIP_DAYS = 7;

/**
 * GET /v1/admin/review/installations/:id/activity — 최근 14일, 날마다 왔는지·무엇을 돌렸는지.
 *
 * "오늘은 왔고 어제는 안 왔고, 오늘 두 개 돌렸는데 하나는 골랐다"를 한눈에 본다.
 * 날짜는 KST. 방문은 그날 앱 이벤트나 Job이 하나라도 있었는지다.
 */
adminRoutes.get("/review/installations/:id/activity", async (c) => {
  const installationId = c.req.param("id");
  if (!isInstallationId(installationId)) {
    return c.json(errorEnvelope("INVALID_INPUT", "installationId가 올바르지 않습니다.", c.get("requestId")), 400);
  }
  const today = kstDay(new Date());
  // 하루 여유를 둔다. KST 날짜 경계와 UTC 경계가 9시간 어긋난다.
  const since = new Date(Date.now() - (ACTIVITY_DAYS + 1) * 86_400_000).toISOString();
  const [days, jobs] = await Promise.all([visitDays(installationId, since), activityJobs(installationId, since)]);
  const activity = buildActivity(days, jobs, today, ACTIVITY_DAYS);
  const queries = await searchQueries(semanticIds(activity.jobs));
  await audit(c, "review_installation_activity", { installationId });
  return c.json({
    today,
    ...activity,
    jobs: activity.jobs.map((job) => ({ ...job, searchQuery: queries.get(job.jobId) ?? null })),
  });
});

/** GET /v1/admin/review/installations-activity?ids=a,b — 설치 목록의 7일 출석 점. */
adminRoutes.get("/review/installations-activity", async (c) => {
  const ids = (c.req.query("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0 || ids.length > 50 || !ids.every(isInstallationId)) {
    return c.json(errorEnvelope("INVALID_INPUT", "ids는 설치 id 1~50개여야 합니다.", c.get("requestId")), 400);
  }
  const today = kstDay(new Date());
  const since = new Date(Date.now() - (STRIP_DAYS + 1) * 86_400_000).toISOString();
  const rows = await visitStrips(ids, since);
  await audit(c, "review_installation_strips", {});
  return c.json({ today, strips: buildStrips(rows, ids, today, STRIP_DAYS) });
});

// ── 모아 보기 ───────────────────────────────────────────────

/** GET /v1/admin/gallery/folders?group=date|installation|status — 러프 폴더와 장수. */
adminRoutes.get("/gallery/folders", async (c) => {
  const group = parseGroup(c.req.query("group"));
  if (!group) return c.json(errorEnvelope("INVALID_INPUT", "group이 올바르지 않습니다.", c.get("requestId")), 400);
  const rows = await galleryFolders(group);
  const folders = rows.map((row) => ({
    key: row.key,
    label: group === "status" ? OUTCOME_LABELS[row.key as OutcomeKey] ?? row.key : row.key,
    count: row.count,
    withImage: row.with_image,
    lastAt: row.last_at,
  }));
  if (group === "status") {
    folders.sort((a, b) => STATUS_ORDER.indexOf(a.key as OutcomeKey) - STATUS_ORDER.indexOf(b.key as OutcomeKey));
  }
  await audit(c, "review_gallery_folders", {});
  return c.json({ group, folders });
});

/**
 * GET /v1/admin/gallery/roughs?group=&key=&cursor= — 한 폴더의 러프 24장.
 *
 * 사용자 사진을 여러 장 여는 유일한 경로다. 그래서 페이지를 열 때마다 **그 페이지의 Job을
 * 하나하나** 열람 기록에 남기고, 원본 열람 때마다 동의를 다시 확인한다. 일괄 다운로드는 없다.
 */
adminRoutes.get("/gallery/roughs", async (c) => {
  const parsed = parseGalleryQuery({ group: c.req.query("group"), key: c.req.query("key"), cursor: c.req.query("cursor") });
  if (!parsed.ok) return c.json(errorEnvelope("INVALID_INPUT", parsed.message, c.get("requestId")), 400);
  const rows = await galleryItems(parsed.query);
  const page = rows.slice(0, GALLERY_PAGE);
  const items = await Promise.all(page.map(async (row) => ({
    jobId: row.id,
    installationId: row.installation_id,
    status: row.status,
    createdAt: row.created_at,
    errorCode: row.error_code,
    personCount: row.person_count,
    selectionCount: row.selection_count,
    outcome: row.outcome,
    outcomeLabel: OUTCOME_LABELS[row.outcome as OutcomeKey] ?? row.outcome,
    exported: row.exported,
    refined: row.refined,
    source: row.source,
    inputUrl: row.input_s3_key ? `/v1/admin/review/jobs/${encodeURIComponent(row.id)}/input` : null,
  })));
  const queries = await searchQueries(semanticIds(items));
  for (const row of page) await audit(c, "review_gallery", { jobId: row.id, installationId: row.installation_id });
  const last = page[page.length - 1];
  return c.json({
    items: items.map((item) => ({ ...item, searchQuery: queries.get(item.jobId) ?? null })),
    inputUrlExpiresInSeconds: null,
    nextCursor: rows.length > GALLERY_PAGE && last ? encodeHistoryCursor({ createdAt: last.created_at, id: last.id }) : null,
  });
});

/** GET /v1/admin/gallery/pose-folders — 포즈 라이브러리 출처·분류 폴더(추론 프록시). */
adminRoutes.get("/gallery/pose-folders", async (c) => {
  const res = await libraryFolders().catch(() => null);
  if (!res || !res.ok) {
    return c.json(errorEnvelope("UPSTREAM_UNAVAILABLE", "추론 서버가 라이브러리 목록을 주지 않았습니다.", c.get("requestId")), 502);
  }
  return c.json(await res.json());
});

/** GET /v1/admin/gallery/poses?source=&category=&q=&cursor= — 포즈 라이브러리 한 페이지. 공용 자산이라 열람 기록은 남기지 않는다. */
adminRoutes.get("/gallery/poses", async (c) => {
  const params = new URLSearchParams();
  for (const key of ["source", "category", "q", "cursor"]) {
    const value = c.req.query(key);
    if (value) params.set(key, value.slice(0, 120));
  }
  params.set("limit", "48");
  const res = await listLibraryPoses(params).catch(() => null);
  if (!res || !res.ok) {
    return c.json(errorEnvelope("UPSTREAM_UNAVAILABLE", "추론 서버가 라이브러리 목록을 주지 않았습니다.", c.get("requestId")), 502);
  }
  return c.json(await res.json());
});

adminRoutes.get("/review/jobs/:id", async (c) => {
  const jobId = c.req.param("id");
  // result_json은 건당 수십~수백 KB라 목록 쿼리에는 넣지 않는다(jobs/store.ts). 여기는
  // Job 하나라 읽어도 되고, 인물별 출력 범위가 이 안에만 있다.
  const job = await queryOne<{
    id: string;
    status: string;
    created_at: string;
    input_s3_key: string | null;
    input_width: number | null;
    input_height: number | null;
    inference_metadata_json: string | null;
    result_json: string | null;
    cut_summary_json: string | null;
    source: string | null;
  }>(
    `SELECT id, status, created_at, input_s3_key, input_width, input_height,
            inference_metadata_json, result_json, cut_summary_json, source
     FROM quality_review_all_jobs WHERE id = $1 AND installation_id IS NOT NULL`,
    [jobId],
  );
  if (!job) return c.json(errorEnvelope("NOT_FOUND", "unknown jobId", c.get("requestId")), 404);

  const [peopleRows, candidates, selections, feedback, refinedRows] = await Promise.all([
    query<AnalysisPersonRow>(
      "SELECT * FROM quality_review_all_analysis_people WHERE job_id = $1 ORDER BY person_index",
      [jobId],
    ),
    query(
      "SELECT * FROM quality_review_all_analysis_candidates WHERE job_id = $1 ORDER BY person_index, rank",
      [jobId],
    ),
    query("SELECT * FROM quality_review_all_confirmed_selections WHERE job_id = $1 ORDER BY person_index", [jobId]),
    queryOne<{ reason: string }>("SELECT reason FROM quality_review_all_job_feedback WHERE job_id = $1", [jobId]),
    query<{
      person_index: number;
      candidate_id: string;
      pose_id: string;
      refined: boolean;
      reason: string;
      object_key: string | null;
      thumbnail_key: string | null;
      limbs_json: string;
      created_at: string;
    }>(
      `SELECT person_index, candidate_id, pose_id, refined, reason, object_key,
              thumbnail_key, limbs_json, created_at
       FROM quality_review_all_refined_artifacts WHERE job_id = $1 ORDER BY person_index, candidate_id`,
      [jobId],
    ),
  ]);

  /**
   * refine 산출물은 키만 DB에 있고 본체는 betaData 버킷에 있다. 검토 화면이 바로
   * 볼 수 있게 동의를 재확인하는 인증 경로를 내려보낸다.
   *
   * `refined=false`인 행도 뺴지 않는다 — 왜 조정하지 않았는지(`reason`)가 조정 결과
   * 만큼이나 중요하다. 그 경우 키가 비어 URL은 null이 된다.
   */
  const refined = await Promise.all(
    refinedRows.map(async (row) => ({
      personIndex: row.person_index,
      candidateId: row.candidate_id,
      poseId: row.pose_id,
      refined: row.refined,
      reason: row.reason,
      limbs: JSON.parse(row.limbs_json || "[]"),
      createdAt: row.created_at,
      bvhUrl: row.object_key ? `/v1/admin/review/jobs/${encodeURIComponent(jobId)}/refined/${row.person_index}/bvh?candidateId=${encodeURIComponent(row.candidate_id)}` : null,
      thumbnailUrl: row.thumbnail_key ? `/v1/admin/review/jobs/${encodeURIComponent(jobId)}/refined/${row.person_index}/thumbnail?candidateId=${encodeURIComponent(row.candidate_id)}` : null,
    })),
  );

  await audit(c, "review_job", { jobId });
  return c.json({
    jobId: job.id,
    status: job.status,
    createdAt: job.created_at,
    source: job.source,
    searchQuery: searchQueryOf(job.source, job.result_json),
    inputUrl: job.input_s3_key ? `/v1/admin/review/jobs/${encodeURIComponent(jobId)}/input` : null,
    inputUrlExpiresInSeconds: null,
    // 관절은 원본 픽셀 좌표다. 화면이 겹쳐 그리려면 그 좌표계의 크기를 알아야 한다.
    image:
      job.input_width && job.input_height
        ? { width: job.input_width, height: job.input_height }
        : null,
    inferenceMetadata: job.inference_metadata_json
      ? JSON.parse(job.inference_metadata_json)
      : null,
    cutSummary: parseCutSummary(job.cut_summary_json),
    people: toReviewPeople(peopleRows, job.result_json),
    candidates,
    selections,
    refined,
    feedback: feedback?.reason ?? null,
  });
});

/**
 * GET /v1/admin/review/pose-candidates/:id/thumbnail?view=front — 관리자용 썸네일.
 *
 * 사용자 경로(`/v1/pose-candidates/:id/thumbnail`)는 설치 토큰을 요구하므로 검토자가
 * 열 수 없다. 후보 그림을 못 보면 "이 결과가 말이 되는가"를 판단할 수 없어 상세
 * 화면의 값이 절반으로 준다.
 *
 * 프록시 본체는 사용자 경로와 같은 `getPoseThumbnail`이다. 포즈 라이브러리는 사용자
 * 데이터가 아니라 공용 자산이라 서명 URL을 만들 것도 없다.
 */
adminRoutes.get("/review/pose-candidates/:id/thumbnail", async (c) => {
  const view = c.req.query("view");
  if (!view) {
    return c.json(
      errorEnvelope("INVALID_INPUT", "view 쿼리 파라미터가 필요합니다.", c.get("requestId")),
      400,
    );
  }
  const upstream = await getPoseThumbnail(c.req.param("id"), view, c.req.header("if-none-match"));
  const headers: Record<string, string> = {
    "Content-Type": upstream.headers.get("Content-Type") ?? "application/octet-stream",
    "Cache-Control": upstream.headers.get("Cache-Control") ?? "private, max-age=86400",
  };
  const etag = upstream.headers.get("ETag");
  if (etag) headers["ETag"] = etag;
  if (upstream.status === 304) return new Response(null, { status: 304, headers });
  return new Response(upstream.body, { status: upstream.status, headers });
});

/**
 * GET /v1/admin/gaps/observations?days=90&cursor=… — 라이브러리 공백 분석용 비식별 관측.
 *
 * 받는 쪽은 Standin-server `pose_gaps pull`이다(계약: 그 저장소 docs/POSE_GAP_LOOP.md).
 * 관리자 토큰에 더해 `GAP_EXPORT_REVIEWERS`에 든 검토자만 받는다. 한 번에 모든 사용자의
 * 관측을 가져가는 경로라서, 한 건씩 여는 검토 화면보다 좁게 연다.
 * 페이지마다 감사 기록을 남기고, 첫 페이지에서는 운영 채널에 알린다.
 */
adminRoutes.get("/gaps/observations", async (c) => {
  const requestId = c.get("requestId");
  const key = config.gapExportHmacKey;
  if (!key) {
    return c.json(
      errorEnvelope("GAP_EXPORT_DISABLED", "공백 관측 export가 설정되지 않았습니다.", requestId),
      503,
    );
  }
  const reviewer = c.get("reviewer") ?? DEFAULT_REVIEWER;
  if (!config.gapExportReviewers.has(reviewer)) {
    return c.json(
      errorEnvelope("FORBIDDEN", "공백 관측 export 권한이 없습니다.", requestId),
      403,
    );
  }

  const now = Date.now();
  const cursor = c.req.query("cursor");
  let state;
  if (cursor) {
    state = decodeCursor(key, cursor, now);
    if (!state) {
      return c.json(
        errorEnvelope("INVALID_CURSOR", "커서가 잘못됐거나 만료됐습니다. 처음부터 다시 받으세요.", requestId),
        400,
      );
    }
  } else {
    const days = parseExportDays(c.req.query("days"));
    if (days === null) {
      return c.json(
        errorEnvelope("INVALID_INPUT", "days는 1~365 정수여야 합니다.", requestId),
        400,
      );
    }
    state = startExport(now, days);
  }

  const rows = await listGapObservations({
    since: windowStart(state),
    until: state.generatedAt,
    after: state.after,
    // 개발자 단말(쿼터 면제 설치)의 시험 분석은 사용자 공백이 아니다.
    excludeInstallations: [...config.quotaExemptInstallations],
    limit: GAP_EXPORT_PAGE_SIZE,
  });
  const salt = exportSalt(key, state.exportId);
  const items = rows
    .map((row) => toObservation(row, salt))
    .filter((item): item is Record<string, unknown> => item !== null);
  const last = rows.at(-1);
  const nextCursor =
    rows.length === GAP_EXPORT_PAGE_SIZE && last
      ? encodeCursor(key, {
          ...state,
          after: { createdAt: last.created_at, jobId: last.job_id, personIndex: last.person_index },
        })
      : null;
  const page = {
    schemaVersion: GAP_EXPORT_SCHEMA_VERSION,
    exportId: state.exportId,
    window: { days: state.days },
    generatedAt: state.generatedAt,
    retention: RETENTION_HINT,
    items,
    nextCursor,
  };

  // 받는 쪽도 같은 검사를 하지만, 걸리면 이미 내보낸 뒤다. 나가기 전에 막는다.
  const problems = privacyProblems(items);
  if (problems.length > 0) {
    notify({
      severity: "P2",
      code: "GAP_EXPORT_PRIVACY",
      message: "공백 관측 export에 원본 ID 모양 값이 섞여 페이지를 막았습니다.",
      context: { problems: problems.slice(0, 5) },
    });
    return c.json(
      errorEnvelope("GAP_EXPORT_PRIVACY", "export 항목이 비식별 검사를 통과하지 못했습니다.", requestId),
      500,
    );
  }

  await audit(c, cursor ? "gap_export_page" : "gap_export_start");
  if (!cursor) {
    notify({
      severity: "P3",
      code: "GAP_EXPORT_STARTED",
      message: "공백 관측 export를 시작했습니다.",
      context: { reviewer, days: state.days },
    });
  }
  return c.json(page);
});

// Authenticated proxies: never hand out S3 bearer URLs that outlive withdrawal.
adminRoutes.get("/review/jobs/:id/input", async c => {
  const jobId = c.req.param("id");
  const job = await queryOne<{ input_s3_key: string | null }>("SELECT input_s3_key FROM quality_review_all_jobs WHERE id=$1", [jobId]);
  if (!job?.input_s3_key) return c.json(errorEnvelope("NOT_FOUND", "not found", c.get("requestId")), 404);
  const blob = await loadInput(job.input_s3_key);
  await audit(c, "review_input", { jobId });
  return new Response(await blob.arrayBuffer(), { headers: { "Content-Type": blob.type, "Cache-Control": "private, no-store" } });
});
adminRoutes.get("/review/jobs/:id/refined/:personIndex/bvh", async c => {
  const target = refinedTarget(c);
  if (!target) return c.json(errorEnvelope("INVALID_INPUT", "invalid target", c.get("requestId")), 400);
  const row = await queryOne<{ object_key: string | null }>(
    "SELECT object_key FROM quality_review_all_refined_artifacts WHERE job_id=$1 AND person_index=$2 AND candidate_id=$3",
    [target.jobId, target.personIndex, target.candidateId]);
  if (!row?.object_key) return c.json(errorEnvelope("NOT_FOUND", "not found", c.get("requestId")), 404);
  const blob = await loadInput(row.object_key);
  await audit(c, "review_refined_bvh", { jobId: target.jobId });
  return new Response(await blob.arrayBuffer(), { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="refined.bvh"', "Cache-Control": "private, no-store" } });
});
