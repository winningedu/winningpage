// Vercel 서버리스 함수: Zoom 웹훅 수신
//
// 왜 필요한가
//   화상 상담이 실제로 몇 분 진행됐는지는 브라우저가 알 수 없다. 상담 창을
//   닫는다고 회의가 끝나는 것도 아니고, 사용자가 탭을 그냥 두고 나가는 경우도
//   있다. 회의 종료 사실과 시각을 아는 주체는 Zoom뿐이라 웹훅이 유일한 통보
//   경로다.
//
// 엔드포인트 등록 절차(CRC)
//   Zoom 앱 설정에서 이 URL을 등록하고 [Validate]를 누르면 Zoom이 먼저
//   `endpoint.url_validation` 이벤트를 보낸다. **3초 안에** plainToken을
//   Secret Token으로 HMAC-SHA256(hex) 한 값과 함께 돌려줘야 등록이 완료된다.
//   그래서 이 라우트는 검증 분기를 다른 어떤 처리보다 먼저 끝낸다.
//
// 페이로드를 믿지 않는다
//   이 엔드포인트는 인증 없이 열려 있어야 한다(Zoom이 호출하므로). 누구나
//   POST할 수 있으므로 x-zm-signature 검증을 통과하지 못한 요청은 본문을
//   읽지도 않고 버린다. 서명 재료는 Secret Token이며 Verification Token(구
//   방식)이 아니다 — 둘 다 앱 설정 화면에 있어서 헷갈리기 쉽다.
//
// 필요 환경변수
//   ZOOM_WEBHOOK_SECRET_TOKEN  — Zoom App > Feature > Event Subscriptions의
//                                "Secret Token". 앱마다 다르고 재생성하면
//                                기존 값은 즉시 무효가 된다.
//
// 등록은 콘솔 작업이라 코드로 처리하지 않는다(toss-webhook.ts와 같은 방침).

import crypto from "node:crypto";
import { PROBLEM_CODE } from "../shared/http/codes.js";
import { baseFactory } from "./_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "./_lib/hono/problem.js";
import { createRootApp } from "./_lib/hono/root.js";
import { getEnv } from "./_lib/supabaseAdmin.js";

interface SignatureInput {
  rawBody: string;
  timestamp: string;
  signature: string;
  secret: string;
}

interface ZoomEnvelope {
  event?: string;
  event_ts?: number;
  payload?: {
    plainToken?: string;
    account_id?: string;
    object?: Record<string, unknown>;
  };
}

// 서명은 **Zoom이 보낸 바이트 그대로**를 대상으로 계산해야 한다. Hono 진입 함수는 Web 표준
// Request 를 받아 c.req.text() 가 원문 그대로 읽으므로(JSON 파싱을 거치지 않는다) 키 순서,
// 공백, 유니코드 이스케이프가 바뀔 수 없다. 옛 Node 함수의 bodyParser 끄기와 파싱된 body 폴백은
// 이 진입 방식에서는 필요 없다.
export const config = { runtime: "nodejs" };

const SIGNATURE_PREFIX = "v0";

// 재전송 방지. Zoom은 실패 시 재시도하므로 너무 좁게 잡으면 정상 재시도를
// 막는다. 5분이면 재시도는 통과하고 캡처된 요청의 재사용은 걸린다.
const MAX_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;

/**
 * x-zm-request-timestamp 신선도 판정.
 *
 * ⚠️ 이 헤더는 **초** 단위다(`"1739923528"`). 같은 요청 안에서도 페이로드의
 *   `event_ts`는 밀리초(`1626230691572`)라 단위가 섞여 있다. 밀리초로 착각하고
 *   Date.now()와 그대로 빼면 차이가 수십 년으로 나와 **모든 요청이 만료로
 *   거절된다** — 2026-08-18에 Zoom URL validation이 계속 실패한 원인이 이것이었다.
 *
 * 서명 대상 문자열에는 헤더 원문을 그대로 써야 하므로, 단위 보정은 신선도
 * 판정에서만 한다.
 */
export function isFreshTimestamp(
  timestampSeconds: string,
  nowMs: number = Date.now(),
): boolean {
  const seconds = Number(timestampSeconds);

  if (!Number.isFinite(seconds) || seconds <= 0) return false;

  return Math.abs(nowMs - seconds * 1000) <= MAX_TIMESTAMP_SKEW_MS;
}

/** 길이가 달라도 예외 없이 false를 돌려준다. */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");

  if (left.length !== right.length || left.length === 0) return false;
  return crypto.timingSafeEqual(left, right);
}

/**
 * x-zm-signature 검증.
 *
 * 서명 대상은 `v0:{x-zm-request-timestamp}:{본문 원문}` 이고, Secret Token으로
 * HMAC-SHA256 한 뒤 hex로 만들어 `v0=` 를 붙인 것이 헤더 값이다.
 */
export function verifySignature({
  rawBody,
  timestamp,
  signature,
  secret,
}: SignatureInput): boolean {
  const message = `${SIGNATURE_PREFIX}:${timestamp}:${rawBody}`;
  const digest = crypto
    .createHmac("sha256", secret)
    .update(message, "utf8")
    .digest("hex");

  return safeEqual(`${SIGNATURE_PREFIX}=${digest}`, signature);
}

/**
 * CRC 응답값. plainToken을 Secret Token으로 HMAC-SHA256 한 뒤 hex로 낸다.
 * 서명 검증과 알고리즘은 같지만 **대상이 다르다** — 이쪽은 plainToken 하나뿐이라
 * v0: 접두어도 타임스탬프도 끼지 않는다.
 */
export function buildEncryptedToken(
  plainToken: string,
  secret: string,
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(plainToken, "utf8")
    .digest("hex");
}

// Zoom 은 인증 헤더가 없으므로 publicRoute 를 쓰지 않는다(DB 클라이언트도 시간대 헤더도 필요 없다).
// CRC 는 3초 안에 답해야 해서 DB 를 만들지 않고, 이 미들웨어는 오류 문구와 로그 라벨만 채운다.
const guard = baseFactory.createMiddleware(async (c, next) => {
  c.set("unhandledMessage", "Internal error");
  c.set("logLabel", "zoom-webhook");
  await next();
});

const sub = baseFactory
  .createApp()
  .post("/", guard, async (c) => {
    const secret = getEnv("ZOOM_WEBHOOK_SECRET_TOKEN");

    if (!secret) {
      // 설정 누락은 우리 잘못이라 5xx로 알린다. Zoom 콘솔에는 검증 실패로 보인다.
      console.error(
        "[zoom-webhook] ZOOM_WEBHOOK_SECRET_TOKEN 환경변수가 없습니다.",
      );
      throw new ProblemError(
        500,
        "Not configured",
        PROBLEM_CODE.INTERNAL_ERROR,
      );
    }

    const timestamp = c.req.header("x-zm-request-timestamp") ?? "";
    const signature = c.req.header("x-zm-signature") ?? "";

    let rawBody: string;

    try {
      rawBody = await c.req.text();
    } catch (error) {
      console.error("[zoom-webhook] 본문을 읽지 못했습니다:", error);
      throw new ProblemError(
        400,
        "Unreadable body",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }

    if (!timestamp || !signature) {
      console.error(
        "[zoom-webhook] 서명 헤더 없음 —",
        JSON.stringify({
          has_timestamp: Boolean(timestamp),
          has_signature: Boolean(signature),
        }),
      );
      throw new ProblemError(
        401,
        "Unsigned request",
        PROBLEM_CODE.UNAUTHENTICATED,
      );
    }

    if (!isFreshTimestamp(timestamp)) {
      console.error(
        "[zoom-webhook] 타임스탬프가 허용 범위를 벗어났습니다 —",
        JSON.stringify({
          timestamp,
          skew_ms: Math.abs(Date.now() - Number(timestamp) * 1000),
        }),
      );
      throw new ProblemError(
        401,
        "Stale request",
        PROBLEM_CODE.UNAUTHENTICATED,
      );
    }

    if (!verifySignature({ rawBody, timestamp, signature, secret })) {
      // 값 자체는 남기지 않는다. 등록 직후 이 로그가 보이면 원인은 대개
      // Secret Token 불일치다(Verification Token을 넣었거나, 앱을 재생성한 경우).
      console.error(
        "[zoom-webhook] 서명 불일치 —",
        JSON.stringify({
          body_len: rawBody.length,
          timestamp,
          // 어느 환경의 토큰이 들어가 있는지 값 없이 가늠하기 위한 지문.
          secret_len: secret.length,
          secret_fingerprint: crypto
            .createHash("sha256")
            .update(secret, "utf8")
            .digest("hex")
            .slice(0, 8),
        }),
      );
      throw new ProblemError(
        401,
        "Invalid signature",
        PROBLEM_CODE.UNAUTHENTICATED,
      );
    }

    let body: ZoomEnvelope;

    try {
      body = JSON.parse(rawBody);
    } catch (error) {
      console.error("[zoom-webhook] JSON 파싱 실패:", error);
      throw new ProblemError(
        400,
        "Invalid JSON",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }

    // ── 엔드포인트 검증(CRC) ────────────────────────────────────────────
    // 등록 시 한 번만 오는 게 아니라 Zoom이 주기적으로 다시 보낸다. 응답이
    // 늦거나 형식이 틀리면 이벤트 구독이 비활성화되므로 항상 처리한다.
    if (body.event === "endpoint.url_validation") {
      const plainToken = String(body.payload?.plainToken || "");

      if (!plainToken) {
        console.error("[zoom-webhook] url_validation에 plainToken이 없습니다.");
        throw new ProblemError(
          400,
          "Missing plainToken",
          PROBLEM_CODE.VALIDATION_FAILED,
        );
      }

      return c.json({
        plainToken,
        encryptedToken: buildEncryptedToken(plainToken, secret),
      });
    }

    // ── 이벤트 처리 ────────────────────────────────────────────────────
    // Zoom은 2xx가 아니면 재시도한다. 처리에 실패해도 "우리가 다시 받아서 될 일"이
    // 아니면 2xx로 닫는 편이 낫다(toss-webhook.ts와 같은 판단).
    switch (body.event) {
      case "meeting.ended": {
        const object = body.payload?.object || {};
        const startTime = String(object.start_time || "");
        const endTime = String(object.end_time || "");

        // ⚠️ object.duration은 **예정된** 회의 길이(분)다. 실제 상담 시간이 아니다.
        //   실제 경과는 start_time~end_time으로 계산한다. 예정 60분 회의를 12분만
        //   하고 끝내도 duration은 60으로 온다.
        const elapsedMs =
          startTime && endTime
            ? Date.parse(endTime) - Date.parse(startTime)
            : Number.NaN;

        console.log(
          "[zoom-webhook] meeting.ended —",
          JSON.stringify({
            meeting_uuid: object.uuid,
            meeting_id: object.id,
            host_id: object.host_id,
            start_time: startTime,
            end_time: endTime,
            scheduled_minutes: object.duration,
            elapsed_minutes: Number.isFinite(elapsedMs)
              ? Math.round(elapsedMs / 60000)
              : null,
          }),
        );

        // TODO(스키마 미정): 상담 기록 테이블에 적재한다. 어떤 상담 건과 잇는지
        //   (meeting_id로 예약을 찾을지, host별로 볼지)가 정해져야 컬럼이 나온다.
        //   적재 전까지는 로그로만 남긴다.
        return c.body(null, 204);
      }

      case "meeting.participant_joined":
      case "meeting.participant_left": {
        const object = body.payload?.object || {};
        const participant =
          (object.participant as Record<string, unknown> | undefined) || {};

        // 참가자별 체류 시간이 필요하면 이 두 이벤트를 짝지어 계산해야 한다.
        // meeting.ended만으로는 "상담사가 먼저 나갔는지"를 알 수 없다.
        console.log(
          `[zoom-webhook] ${body.event} —`,
          JSON.stringify({
            meeting_uuid: object.uuid,
            participant_user_id: participant.user_id,
            participant_uuid: participant.participant_uuid,
            time: participant.join_time || participant.leave_time,
          }),
        );

        return c.body(null, 204);
      }

      default: {
        // 구독만 해두고 아직 안 쓰는 이벤트. 무엇이 오는지 알아야 구독을 좁힐 수
        // 있으므로 이름만 남긴다.
        console.log(
          "[zoom-webhook] 처리하지 않는 이벤트 —",
          JSON.stringify({ event: body.event }),
        );
        return c.body(null, 204);
      }
    }
  })
  .all("/", methodNotAllowed("POST"));

const app = createRootApp().route("/api/zoom-webhook", sub);

export default { fetch: app.fetch };
