import crypto from "node:crypto";
import {
  CREATE_SERVICE_TICKET_CODE,
  createServiceTicketBody,
  type createServiceTicketResponse,
} from "@winning/shared/account/create-service-ticket.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { resolveUser } from "#api/_lib/httpAuth.js";
import { assertNotQaAccount } from "#api/_lib/qaAccount.js";
import {
  clean,
  hasPaidServiceAccess,
  SERVICE_CONFIGS,
} from "#api/_lib/serviceAccess.js";
import { tenantReasonExtra } from "#api/_lib/tenantUsage.js";

// publicRoute 로 두고 인증을 핸들러 안에서 수행한다(account/check-service-access.ts 와 같은 패턴).
// service_key==='suhaeng' 분기는 원래 토큰 검사보다 먼저 실행되어 무인증으로도 200 을 낸다
// (user() 는 핸들러 진입 전에 무조건 401 을 걸어 이 순서를 재현할 수 없다). 나머지 순서는 원본 그대로다:
// 400 -> target_url 500 -> SSO_SECRET 500 -> 인증 401 -> QA 403 -> 이용권 403.
const PAID_MESSAGE = "유료결제이후 이용해주세요!";
// 기간 만료 전용 안내(apps/api/_lib/serviceAccess.ts 의 checkProgramAccessTable 참고).
// ToS(StudentService.jsx/ParentService.jsx 제3항)가 이미 쓰는 "재결제(재구매)" 어휘를 그대로 따른다.
// "결제해 주세요" 로만 쓰면 이미 낸 돈을 부정하는 말로 읽힌다.
const EXPIRED_MESSAGE =
  "이용 기간이 만료되었습니다. 계속 이용하시려면 재결제(재구매)해 주세요.";

const TICKET_TTL_SECONDS = Number(process.env.SSO_TICKET_TTL_SECONDS || 180);

function base64urlJson(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function signTicket(payload: Record<string, unknown>, secret: string) {
  const header = { alg: "HS256", typ: "JWT" };
  const body = `${base64urlJson(header)}.${base64urlJson(payload)}`;
  const signature = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  return `${body}.${signature}`;
}

function getUserName(
  user:
    | { user_metadata?: Record<string, unknown>; email?: string | null }
    | null
    | undefined,
) {
  const meta = user?.user_metadata || {};
  return clean(
    meta.name || meta.full_name || meta.student_name || user?.email || "",
  );
}

function getEnv(...keys: string[]) {
  for (const key of keys) {
    const value = clean(process.env[key]);
    if (value) return value;
  }
  return "";
}

const guard = publicRoute({
  unhandledMessage: "서비스 입장권 생성 중 오류가 발생했습니다.",
  logLabel: "create-service-ticket",
});

export const createServiceTicket = publicFactory
  .createApp()
  .post("/", guard, validate("json", createServiceTicketBody), async (c) => {
    const { service_key } = c.req.valid("json");

    // 수행평가 인앱 전환(하드 전환, 2026-08-13 사용자 확정): 외부 앱 SSO 티켓은 더 이상 만들지 않는다.
    // 구 링크, 북마크로 이 엔드포인트가 호출될 수 있어 인앱 경로 안내로 답한다.
    // 응답 필드는 기존 SSO 티켓 응답과 같은 redirect_url 이다(apps/web/src/lib/paidServiceAccess.ts 가 그대로 쓴다).
    if (clean(service_key) === "suhaeng") {
      return c.json({
        service_key: "suhaeng",
        redirect_url: "/app/performance",
      } satisfies z.output<typeof createServiceTicketResponse>);
    }

    const config = SERVICE_CONFIGS[clean(service_key)];
    if (!config) {
      throw new ProblemError(
        400,
        "알 수 없는 서비스입니다.",
        CREATE_SERVICE_TICKET_CODE.UNKNOWN_SERVICE,
      );
    }

    if (!config.target_url) {
      throw new ProblemError(
        500,
        `${config.service_name} target_url 환경변수가 필요합니다.`,
        PROBLEM_CODE.INTERNAL_ERROR,
      );
    }

    const secret = getEnv("SSO_SECRET");
    if (!secret || secret.length < 32) {
      throw new ProblemError(
        500,
        "SSO_SECRET 환경변수가 필요합니다. 32자 이상으로 설정해주세요.",
        PROBLEM_CODE.INTERNAL_ERROR,
      );
    }

    const authed = await resolveUser({ headers: nodeHeaders(c) });
    if (!authed) {
      throw new ProblemError(401, PAID_MESSAGE, PROBLEM_CODE.UNAUTHENTICATED);
    }

    const { userId } = authed;
    const supabaseAdmin = c.var.supabaseAdmin();
    // 외부 서비스로 넘어가는 입장권은 실제 서비스 운영에 닿는다. QA 계정에는 발급하지 않는다.
    await assertNotQaAccount(supabaseAdmin, userId);
    const access = await hasPaidServiceAccess(supabaseAdmin, userId, config);

    if (!access.allowed) {
      throw new ProblemError(
        403,
        access.reason === "period_expired" ? EXPIRED_MESSAGE : PAID_MESSAGE,
        PROBLEM_CODE.FORBIDDEN,
        tenantReasonExtra(access.reason),
      );
    }

    const now = Date.now();
    const ticketId = crypto.randomUUID();
    const issuedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + TICKET_TTL_SECONDS * 1000).toISOString();
    const userName = getUserName(authed.user);

    const ticket = signTicket(
      {
        ticket_id: ticketId,
        nonce: ticketId,
        winning_user_id: userId,
        profile_id: userId,
        service_key: config.service_key,
        user_name: userName,
        student_name: userName,
        issued_at: issuedAt,
        expires_at: expiresAt,
      },
      secret,
    );

    const { error: insertError } = await supabaseAdmin
      .from("sso_tickets")
      .insert({
        ticket_id: ticketId,
        ticket_hash: sha256(ticket),
        service_key: config.service_key,
        winning_user_id: userId,
        user_name: userName,
        issued_at: issuedAt,
        expires_at: expiresAt,
      });

    if (insertError) {
      console.error("sso_tickets insert error:", insertError);
      throw new ProblemError(
        500,
        "sso_tickets 테이블이 없거나 저장 권한이 없습니다. 추가 SQL 적용이 필요합니다.",
        PROBLEM_CODE.INTERNAL_ERROR,
      );
    }

    const redirectUrl = new URL(config.target_url);
    redirectUrl.searchParams.set("sso_ticket", ticket);

    return c.json({
      service_key: config.service_key,
      redirect_url: redirectUrl.toString(),
      expires_at: expiresAt,
    } satisfies z.output<typeof createServiceTicketResponse>);
  })
  .all("/", methodNotAllowed("POST"));
