// GET|POST /api/nice-identity-callback?rid=<request_id>
//
// NICE 표준창이 인증을 마치고 사용자를 돌려보내는 지점이다. 우리 프론트가
// 부르는 API가 아니라 **브라우저가 이동해 오는 페이지**라서, JSON이 아니라
// 화면을 반환한다. 바깥 쪽이 정한 모양이라 problem 으로 바꾸지 않는다.
//
// 왜 302 리다이렉트가 아니라 HTML + postMessage인가
//   통합인증 표준창은 window.open으로 띄우는 팝업이다(가이드 3단계). 팝업 안에서
//   /signup으로 302를 보내면 앱 전체가 팝업 안에 다시 뜬다. 원래 창은 아무것도
//   모른 채 그대로다. 그래서 결과를 opener로 postMessage 하고 팝업을 닫는다.
//   docs/auth-signup-spec.md §2.3은 302로 적혀 있는데, 그건 표준창을 페이지
//   이동 방식으로 쓰던 구 규격 기준이라 여기서 갈라진다.
//   opener가 없으면(팝업이 아니라 직접 열린 경우) 리다이렉트로 물러난다.
//
// 신뢰 경계
//   rid는 return_url에 실려 나갔다가 돌아오므로 사용자가 볼 수 있고 바꿀 수도
//   있다. 그래서 rid만으로 인증됐다고 판단하지 않는다. 실제 판정은 NICE의
//   /auth/result 호출이 한다. 저장해 둔 transaction_id와 콜백이 들고 온
//   web_transaction_id가 모두 맞아야 복호화까지 간다.
//
// ⚠️ 남은 연결: 가입 RPC(complete_signup_profile)가 아직 이 결과를 소비하지
//    않는다. consumed_at을 찍는 주체가 없으므로, 지금은 "인증을 했다"는 사실만
//    남고 가입 절차를 강제하지는 못한다.

import {
  NICE_CALLBACK_REASON,
  NICE_IDENTITY_MESSAGE_TYPE,
  NICE_IDENTITY_STORAGE_KEY,
  niceCallbackInputSchema,
  type niceCallbackPayloadSchema,
} from "@winning/shared/account/nice-identity-callback.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { Context } from "hono";
import type { z } from "zod";
import { errorMessage, readErrorProp } from "#api/_lib/account/niceError.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { problemResponse } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import {
  computeKoreanAge,
  fetchAuthResult,
  isUnder14,
  parseNiceBirthDate,
} from "#api/_lib/niceIdentity.js";
import { getEnv } from "#api/_lib/supabaseAdmin.js";

type Payload = z.output<typeof niceCallbackPayloadSchema>;

// NICE /auth/result 응답(fetchAuthResult 복호화 결과) 중 이 라우트가 실제로
// 읽는 필드만 담는다. 문서의 다른 필드는 싣지 않는다.
interface NiceAuthFields {
  birthdate?: string;
  ci?: string;
  di?: string;
  name?: string;
  gender?: string;
  national_info?: string;
  mobile_no?: string;
  mobile_co?: string;
  auth_method?: string;
}

interface RenderInput {
  status: number;
  origin: string;
  payload: Payload;
  fallbackPath: string;
}

const guard = publicRoute({
  unhandledMessage: "본인확인 결과를 처리하지 못했습니다.",
  logLabel: "nice-identity-callback",
});

/** 결과를 알릴 프론트 오리진. 콜백 URL과 같은 사이트다. */
function getSiteOrigin() {
  const explicit = getEnv("PUBLIC_SITE_URL", "VITE_SITE_URL");
  if (explicit) return new URL(explicit).origin;

  // 별도 설정이 없으면 콜백 URL의 오리진을 쓴다. 같은 배포에 붙어 있으므로
  // 이게 사실상 정답이고, 환경변수를 하나 더 요구하지 않아도 된다.
  return new URL(getEnv("NICE_RETURN_URL")).origin;
}

function escapeJson(value: unknown) {
  // </script> 로 스크립트 블록이 끊기는 것을 막는다.
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/**
 * 팝업을 닫으면서 결과를 부모 창에 알린다.
 * opener가 없으면 프론트로 이동시킨다(팝업이 아닌 경로 대비).
 */
function renderResult(
  c: Context,
  { status, origin, payload, fallbackPath }: RenderInput,
) {
  const fallback = new URL(fallbackPath, origin);

  for (const [key, value] of Object.entries(payload)) {
    if (value !== undefined && value !== null)
      fallback.searchParams.set(key, String(value));
  }

  const html = `<!doctype html>
<meta charset="utf-8">
<title>본인확인</title>
<body style="font:14px/1.6 system-ui,sans-serif;padding:24px;text-align:center">
<p>본인확인 결과를 처리하고 있습니다…</p>
<script>
(function () {
  var payload = ${escapeJson({ type: NICE_IDENTITY_MESSAGE_TYPE, ...payload })};
  var origin = ${escapeJson(origin)};

  // 보조 채널. postMessage 는 조용히 유실될 수 있다(오리진 불일치, COOP 로
  // opener 단절, 전달 전 창 파괴). 그러면 부모는 "창이 닫혔다"만 보고 인증
  // 결과를 영영 못 받는다. 콜백과 부모는 **같은 오리진**이므로 localStorage 로
  // 한 번 더 남겨 두면 부모가 창 닫힘을 감지했을 때 그 값을 주워 갈 수 있다.
  // 결과는 곧바로 소비되고 지워진다(apps/web/src/pages/signup/identityVerification.ts).
  try {
    localStorage.setItem(
      '${NICE_IDENTITY_STORAGE_KEY}',
      JSON.stringify({ at: Date.now(), payload: payload })
    );
  } catch (e) {}

  try {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(payload, origin);
      window.close();
      return;
    }
  } catch (e) {}
  location.replace(${escapeJson(fallback.toString())});
})();
</script>
</body>`;

  // 인증 결과가 브라우저나 중간 캐시에 남으면 안 된다.
  return c.body(html, status as 200 | 500, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
}

/** POST 본문(JSON 또는 폼)의 값. 읽지 못하면 비어 있는 것으로 본다. */
async function readBody(c: Context): Promise<unknown> {
  if (c.req.method !== "POST") return {};
  const type = c.req.header("content-type") ?? "";
  try {
    if (type.includes("application/json")) return await c.req.json();
    if (
      type.includes("application/x-www-form-urlencoded") ||
      type.includes("multipart/form-data")
    ) {
      return await c.req.parseBody();
    }
  } catch {
    // 깨진 본문은 값이 없는 것과 같다.
  }
  return {};
}

function readInput(source: unknown) {
  return niceCallbackInputSchema.safeParse(source).data ?? {};
}

// Hono 는 HEAD 를 GET 핸들러로 보낸다. 그러면 HEAD 하나가 NICE 결과를 조회하고 행을 pending 에서 옮겨, 사용자의 실제 GET 이 already_processed 가 된다.
// 옛 핸들러처럼 GET, POST 만 받는다. HEAD 도 어떤 일보다 먼저 405 이고 Allow 에 HEAD 를 넣지 않는다.
const ALLOW = "GET, POST";

function notAllowed(c: Context): Response {
  c.header("Allow", ALLOW);
  return problemResponse(
    c,
    405,
    "Method not allowed",
    PROBLEM_CODE.METHOD_NOT_ALLOWED,
  );
}

const rejectHead = publicFactory.createMiddleware(async (c, next) => {
  if (c.req.method === "HEAD") return notAllowed(c);
  await next();
});

export const niceIdentityCallback = publicFactory
  .createApp()
  .on(["GET", "POST"], "/", guard, rejectHead, async (c) => {
    // method_type을 GET으로 요청하지만, 설정이 바뀌어도 깨지지 않게 둘 다 읽는다.
    const query = readInput(c.req.query());
    const body = readInput(await readBody(c));
    const rid = String(query.rid || body.rid || "").trim();
    const webTransactionId = String(
      query.web_transaction_id || body.web_transaction_id || "",
    ).trim();

    let origin: string;
    try {
      origin = getSiteOrigin();
    } catch {
      // 오리진조차 못 구하면 안내할 곳이 없다. 이건 배포 설정 오류다.
      console.error(
        "[nice-identity-callback] NICE_RETURN_URL 설정이 잘못되었습니다.",
      );
      return c.json(
        { ok: false, reason: NICE_CALLBACK_REASON.SERVER_MISCONFIGURED },
        500,
      );
    }

    const fail = (reason: string, status = 200) =>
      renderResult(c, {
        status,
        origin,
        payload: { ok: false, verify: "failed", reason },
        fallbackPath: "/signup",
      });

    // 사용자가 표준창을 닫은 경우 web_transaction_id 없이 돌아온다.
    if (!rid) return fail(NICE_CALLBACK_REASON.INVALID_REQUEST);
    if (!webTransactionId) return fail(NICE_CALLBACK_REASON.CANCELED);

    try {
      const supabase = c.var.supabaseAdmin();

      const { data: row, error: selectError } = await supabase
        .from("identity_verifications")
        .select(
          // auth_ticket, auth_iterators는 더 이상 읽지 않는다. 키 재료는
          // /auth/result 시점의 토큰에서 나온다. 컬럼은 감사 기록으로만 남는다.
          "id, status, purpose, transaction_id, expires_at",
        )
        .eq("request_id", rid)
        .maybeSingle();

      if (selectError) throw selectError;
      if (!row) return fail(NICE_CALLBACK_REASON.UNKNOWN_REQUEST);

      // 이미 처리된 요청을 다시 열지 않는다(콜백 재생 방지).
      if (row.status !== "pending")
        return fail(NICE_CALLBACK_REASON.ALREADY_PROCESSED);

      // transaction_id는 DB 스키마상 nullable이지만, 이 저장소의 유일한 삽입
      // 경로(nice-identity-start.ts)는 issueAuthUrl() 응답에서 얻은 값을 항상
      // 채운다. 그럼에도 null인 행을 만나면(수동 조작이나 경로 밖 삽입) 결과 조회에
      // 필수인 키가 없는 것이므로 방어적으로 막는다.
      if (!row.transaction_id) {
        console.error(
          "[nice-identity-callback] identity_verifications.transaction_id 없음:",
          row.id,
        );
        return fail(NICE_CALLBACK_REASON.SERVER_ERROR);
      }

      if (new Date(row.expires_at).getTime() < Date.now()) {
        await supabase
          .from("identity_verifications")
          .update({ status: "expired" })
          .eq("id", row.id)
          .eq("status", "pending");

        return fail(NICE_CALLBACK_REASON.TIMEOUT);
      }

      let result: NiceAuthFields;

      try {
        result = await fetchAuthResult({
          webTransactionId,
          transactionId: row.transaction_id,
          requestNo: rid,
        });
      } catch (vendorError) {
        console.error(
          "[nice-identity-callback] NICE 결과 조회 실패:",
          vendorError,
        );

        await supabase
          .from("identity_verifications")
          .update({
            status: "failed",
            web_transaction_id: webTransactionId,
            error_message: errorMessage(vendorError).slice(0, 500),
          })
          .eq("id", row.id)
          .eq("status", "pending");

        // 세 가지를 구분한다. 사용자에게 할 말이 다르기 때문이다.
        //   invalid_signature   위변조 신호. 재시도로 풀리지 않는다
        //   invalid_result      NICE가 result_code로 거절. 이것도 재시도 대상이 아니다
        //   vendor_unavailable  NICE에 닿지 못함(네트워크, 타임아웃). 이때만 "잠시 후 다시"
        const reason = readErrorProp(vendorError, "integrityFailed")
          ? NICE_CALLBACK_REASON.INVALID_SIGNATURE
          : readErrorProp(vendorError, "niceResultCode")
            ? NICE_CALLBACK_REASON.INVALID_RESULT
            : NICE_CALLBACK_REASON.VENDOR_UNAVAILABLE;

        return fail(reason);
      }

      const birthDate = parseNiceBirthDate(result.birthdate);
      const under14 = isUnder14(birthDate);

      const { error: updateError } = await supabase
        .from("identity_verifications")
        .update({
          status: "verified",
          web_transaction_id: webTransactionId,
          ci: result.ci || null,
          di: result.di || null,
          name: result.name || null,
          birth_date: birthDate ? birthDate.toISOString().slice(0, 10) : null, // tz-literal-ok: parseNiceBirthDate 가 Date.UTC 로 만든 날짜다
          gender: result.gender || null,
          nationality: result.national_info || null,
          mobile: result.mobile_no || null,
          carrier: result.mobile_co || null,
          auth_method: result.auth_method || null,
          is_under14: under14,
          verified_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .eq("status", "pending");

      if (updateError) throw updateError;

      // 법정대리인 인증인데 본인이 미성년자면 통과시키면 안 된다. 저장은 이미
      // 끝났으므로(근거는 남긴다) 프론트에만 실패로 알린다.
      if (row.purpose === "under14_guardian" && under14 !== false) {
        return fail(NICE_CALLBACK_REASON.GUARDIAN_AGE);
      }

      return renderResult(c, {
        status: 200,
        origin,
        payload: {
          ok: true,
          verify: "success",
          rid,
          // 결과 원문은 넘기지 않는다. 프론트가 알아야 할 건 분기에 쓸 값뿐이다.
          // mobile만 예외다. 법정대리인(학부모) 휴대폰 번호 프리필에 그대로 써야
          // 하므로 숫자만 남겨 함께 실어 보낸다(값이 없으면 빈 문자열, 조회는
          // apps/api/_routes/account/nice-identity-result.ts가 새로고침 이후 경로를 맡는다).
          is_under14: under14 === null ? "" : String(under14),
          age: computeKoreanAge(birthDate) ?? "",
          mobile: (result.mobile_no || "").replace(/[^0-9]/g, ""),
        },
        fallbackPath: "/signup",
      });
    } catch (error) {
      console.error("[nice-identity-callback] 오류:", error);
      return fail(NICE_CALLBACK_REASON.SERVER_ERROR);
    }
  })
  .all("/", notAllowed);
