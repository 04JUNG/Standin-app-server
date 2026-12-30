import { balance } from "../access/ledger.js";
import { amendContext } from "../requestContext.js";
import { accessManagementRequest, installationAccess } from "../access/policy.js";
import type { MiddlewareHandler } from "hono";
import { config } from "../config.js";
import type { AppEnv } from "../env.js";
import { errorEnvelope } from "../mapping.js";
import { CLIENT_VERSION_HEADER, isSupportedClientVersion } from "../client-version/policy.js";
import { updateRequired } from "../client-version/response.js";
import { authenticateInstallation } from "./store.js";

export const INSTALLATION_ID_HEADER = "X-Installation-Id";
export const DEVICE_TOKEN_HEADER = "X-Device-Token";

export function createRequireInstallation(
  authenticate: typeof authenticateInstallation = authenticateInstallation,
  access: typeof installationAccess = installationAccess,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const installationId = c.req.header(INSTALLATION_ID_HEADER) ?? "";
    const deviceToken = c.req.header(DEVICE_TOKEN_HEADER) ?? "";
    if (!installationId || !deviceToken) {
      return c.json(
        errorEnvelope("INSTALLATION_REQUIRED", "설치 등록이 필요합니다.", c.get("requestId")),
        401,
      );
    }
    const installation = await authenticate(installationId, deviceToken);
    if (!installation) {
      return c.json(
        errorEnvelope(
          "INVALID_INSTALLATION",
          "설치 인증정보가 유효하지 않습니다.",
          c.get("requestId"),
        ),
        401,
      );
    }
    // Keep data withdrawal available even on an unsupported desktop release.
    const withdrawing =
      c.req.method === "DELETE" && (c.req.path === "/v1/installations/current/data" || /^\/v1\/replays(?:\/[a-f0-9-]{36})?$/.test(c.req.path));
    const version = c.req.header(CLIENT_VERSION_HEADER) ?? installation.appVersion;
    if (!withdrawing && !isSupportedClientVersion(version)) return updateRequired(c);
    if (installation.consentVersion !== config.consentVersion) {
      return c.json(
        errorEnvelope(
          "CONSENT_REQUIRED",
          "최신 베타 데이터 수집 동의가 필요합니다.",
          c.get("requestId"),
        ),
        403,
      );
    }
    c.set("installationId", installation.id);
    amendContext({installationId:installation.id});
    if (config.accessGateEnabled && !accessManagementRequest(c.req.method, c.req.path)) {
      const permission = await access(installation.id);
      if (!permission.allowed)
        return c.json(errorEnvelope("ACCESS_CODE_REQUIRED",
          permission.codeRegistered ? "이용 권한이 종료되었습니다." :
            permission.showBetaEndedNotice ? "오픈베타가 종료되었습니다. 이용 코드를 등록해 주세요." :
              "이용 코드를 등록해 주세요.", c.get("requestId")),403);
      amendContext({codeId:permission.codeId});
      if (permission.codeId && c.req.method==="POST" &&
          c.req.path==="/v1/analysis/jobs" &&
          (await balance(permission.codeId)).available<=0) {
        return c.json(errorEnvelope("AI_TOKENS_EXHAUSTED",
          "사용 가능한 토큰이 없습니다. 다음 달 충전을 기다리거나 운영자에게 문의해 주세요.",c.get("requestId")),402);
      }
    }
    await next();
  };
}

export const requireInstallation = createRequireInstallation();
