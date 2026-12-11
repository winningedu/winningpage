// 관리자 요청(쓰기와 조회)의 감사 행(admin_access_logs)을 만들고 적재한다. Hono 관리자 미들웨어가 응답 뒤에 부른다.
// 쓰기가 서비스 롤로 나가 DB 트리거가 auth.uid() 를 못 보므로, 누가 어느 메뉴를 바꿨는지는 여기서 남긴다.
// 조회도 남긴다: 개인정보의 안전성 확보조치 기준의 접속기록은 처리한 업무에 조회를 포함한다.
// 요청 본문, 응답 본문, 쿼리 값, user agent 는 싣지 않는다(개인정보가 섞일 수 있다).
// 권한 변경 라우트만 허용 필드를 meta.before, meta.after, meta.target 으로, 사유를 reason 으로 싣는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest } from "@vercel/node";
import type { AdminAuditAction } from "#shared/access-log/contract.js";
import { resolvePermissionKey } from "../adminPermission.js";
import { scheduleAfterResponse } from "../afterResponse.js";

/** 감사 행에 쓰는 요청 값. VercelRequest 와 Hono 미들웨어(api/_lib/hono/admin.ts)가 같은 모양으로 넘긴다. */
export type AuditRequest = Pick<VercelRequest, "method" | "url" | "headers"> & {
  /** 경로 값(Hono 경로 파라미터). */
  query?: Record<string, unknown>;
};

/** 권한 변경 라우트가 감사 행에 더하는 값. 라우트가 허용 필드만 골라 넣는다. */
export interface AuditDetail {
  /** 서버가 정한 대상 id. 있으면 경로 값보다 먼저 쓴다. */
  targetId?: string;
  reason?: string;
  /** 쓰기 전에 읽은 값. 응답 상태와 상관없이 싣는다. */
  before?: Record<string, unknown>;
  /** 저장한 값. 2xx 응답에만 싣는다. */
  after?: Record<string, unknown>;
  /** 대상의 그때 이름(권한 묶음은 묶음 이름, 관리자는 이메일과 이름). */
  target?: string | { email: string | null; name: string | null };
}

export interface AdminAuditInput extends AuditDetail {
  req: AuditRequest;
  statusCode: number;
  /** 토큰에서 확인한 관리자. 본문 값은 쓰지 않는다. */
  actor: { userId: string; email: string | null };
  /** 권한 판정에 요청한 메뉴 키(별칭 해석 전). */
  requestedKey: string;
  action?: AdminAuditAction;
  /** Idempotency-Key 로 저장한 응답을 재생한 요청이면 true(다시 처리하지 않았다). */
  replay?: boolean;
}

const DEFAULT_ACTION: Record<string, AdminAuditAction> = {
  GET: "view",
  POST: "create",
  PATCH: "update",
  PUT: "update",
  DELETE: "delete",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** HEAD 는 본문이 없어 감사 대상이 아니다. */
export function isAuditableMethod(method: string | undefined): boolean {
  return method !== undefined && method in DEFAULT_ACTION;
}

function pathOf(req: AuditRequest): string {
  return req.url?.split("?")[0] ?? "";
}

// ?id= 쿼리만으로 대상이 정해지지 않게, 경로 조각에 실제로 있는 값만 대상 id 로 본다.
function pathParam(req: AuditRequest, name: string): string | null {
  const value = req.query?.[name];
  if (typeof value !== "string" || value === "") return null;
  const segments = pathOf(req)
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  return segments.includes(value) ? value : null;
}

// Vercel 은 x-forwarded-for 를 덮어써 외부에서 보낸 값을 넘기지 않는다(스푸핑 방지).
// https://vercel.com/docs/headers/request-headers (2026-11-24 확인, 문서 갱신 2025-12-13)
function clientIp(req: AuditRequest): string | null {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded !== "string") return null;
  return forwarded.split(",")[0]?.trim() || null;
}

export function buildAdminAuditRow(
  input: AdminAuditInput,
): Record<string, unknown> {
  const { req, actor } = input;
  const method = req.method ?? "";
  const requestId = req.headers["x-vercel-id"];
  const meta: Record<string, unknown> = {
    route: pathOf(req),
    method,
    status: input.statusCode,
    requestId: typeof requestId === "string" ? requestId : null,
    ip: clientIp(req),
    ...(input.replay ? { replay: true } : {}),
    ...(input.target === undefined ? {} : { target: input.target }),
    ...(input.before === undefined ? {} : { before: input.before }),
    ...(input.after !== undefined &&
    input.statusCode >= 200 &&
    input.statusCode < 300
      ? { after: input.after }
      : {}),
  };

  let targetId: string | null = null;
  for (const name of ["id", "profileId"]) {
    const value = pathParam(req, name);
    if (value === null) continue;
    if (UUID_PATTERN.test(value)) {
      targetId ??= value;
    } else {
      meta.targetId ??= value;
    }
  }

  return {
    profile_id: actor.userId,
    actor_email: actor.email,
    actor_kind: "hq",
    action: input.action ?? DEFAULT_ACTION[method],
    resource_key:
      resolvePermissionKey(input.requestedKey) ?? input.requestedKey,
    target_id: input.targetId ?? targetId,
    reason: input.reason ?? null,
    row_count: null,
    meta,
  };
}

/** 응답을 보낸 뒤에 감사 행을 적재하도록 예약한다. */
export function scheduleAdminAudit(
  admin: () => SupabaseClient,
  input: AdminAuditInput,
): void {
  scheduleAfterResponse(() => writeAdminAudit(admin, input));
}

/** 적재 실패는 응답을 바꾸지 않는다. 요청 id 한 줄만 남겨 나중에 찾게 한다. */
export async function writeAdminAudit(
  admin: () => SupabaseClient,
  input: AdminAuditInput,
): Promise<void> {
  try {
    const row = buildAdminAuditRow(input);
    const { error } = await admin().from("admin_access_logs").insert(row);
    if (error) throw error;
  } catch {
    const requestId = input.req.headers["x-vercel-id"];
    console.error(
      "[admin-audit] 감사 로그 적재 실패",
      JSON.stringify({
        requestId: typeof requestId === "string" ? requestId : null,
        route: pathOf(input.req),
        method: input.req.method ?? null,
      }),
    );
  }
}
