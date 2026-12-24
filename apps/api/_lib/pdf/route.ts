// POST /api/report-pdf  (application/x-www-form-urlencoded: html, filename, token, baseUrl)
//
// 모바일, 인앱 리포트 PDF 다운로드(QA 2차 시트 행39, 56, 파일48 영상). 학습진단, 목표관리 성장 리포트, 수행평가 리포트가
// 카카오톡 인앱 등에서는 window.print() 와 react-to-print(iframe 인쇄)가 무동작이라, 서버가 puppeteer-core 로 PDF 를 만들어
// Content-Disposition: attachment 로 응답한다(카카오 데브톡 공식 답변: 인앱 다운로드는 이 방식만 된다).
//
// 클라이언트는 반드시 최상위 내비게이션(숨김 form method=post submit)으로 이 엔드포인트를 부른다
// (apps/web/src/lib/report/downloadReportPdf.ts). fetch 와 blob 은 카카오 인앱에서 0바이트 파일이 된다.
// 그래서 api 클라이언트(ky)로 옮기지 않고, 응답도 바이너리 PDF 와 폼용 HTML 오류 페이지를 유지한다.
//
// 토큰은 헤더가 아니라 폼 본문(token 필드)으로 온다. form submit 은 커스텀 Authorization 헤더를 실을 수 없다.
// 그래서 userRoute 가 아니라 publicRoute 를 쓰고, 같은 검증(auth.getUser)을 핸들러가 직접 부른다.
//
// 오류 모양: 폼 요청(Content-Type 이 urlencoded)은 HTML 오류 페이지, 그 밖은 problem.
// 폼 제출은 응답이 새 문서로 그려지므로 JSON 을 주면 원래 리포트 화면 대신 JSON 텍스트가 보인다(FIX-5).
// 진입 함수 apps/api/report-pdf.ts 가 이 앱을 루트 앱에 붙인다. 파일을 따로 두는 것은 Chromium 메모리를 다른 핸들러와 나누지 않기 위해서다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  REPORT_PDF_ERROR,
  reportPdfBody,
} from "@winning/shared/report-pdf/contract.js";
import type { Context } from "hono";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, problemResponse } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { takeIpAttempt } from "#api/_lib/ipAttempt.js";
import { renderReportPdf } from "#api/_lib/pdf/render.js";
import {
  buildContentDispositionHeader,
  createSlidingWindowRateLimiter,
  isAllowedBaseUrl,
  isHtmlTooLarge,
  REPORT_PDF_RATE_LIMIT_MAX,
  REPORT_PDF_RATE_LIMIT_WINDOW_MS,
  RenderQueueTimeoutError,
  renderErrorPage,
  sanitizeFileName,
  sanitizePrintHtml,
} from "#api/_lib/pdf/report.js";
import { getClientIp } from "#api/_lib/phoneCode.js";

const guard = publicRoute({
  unhandledMessage: "PDF 생성 중 오류가 발생했습니다.",
  logLabel: "report-pdf",
});

// 인스턴스 로컬 인메모리 한도, 사용자당 1분에 5회. 인스턴스 재시작이나 다중 인스턴스 스케일아웃에서는 한도가 리셋되거나 분산될 수 있지만,
// 브라우저 렌더는 비용이 크므로 한 인스턴스가 한 사용자에게 무제한으로 소모되는 것을 막는 1차 방어선이다.
const rateLimiter = createSlidingWindowRateLimiter(
  REPORT_PDF_RATE_LIMIT_MAX,
  REPORT_PDF_RATE_LIMIT_WINDOW_MS,
);

// 토큰 검증(auth.getUser)은 잘못된 토큰에도 Supabase 인증 호출을 쓴다. 사용자 한도는 사용자 id 가 있어야 걸리므로 그 앞을 IP 로 막는다.
// 한 학교 NAT 뒤 여러 학생이 함께 받아도 걸리지 않게 넉넉하게 잡았고, 사용자당 1분 5회 한도는 그대로다.
const REPORT_PDF_IP_LIMIT = {
  scope: "report-pdf",
  max: 60,
  windowSeconds: 60,
};

export function isFormRequest(c: Context): boolean {
  return (c.req.header("content-type") ?? "").includes(
    "application/x-www-form-urlencoded",
  );
}

// 폼 오류 페이지의 "돌아가기" 링크. Referer 가 있으면 원래 리포트 페이지로, 없으면 홈으로 보낸다.
// Referer 는 신뢰할 수 없는 값이라 renderErrorPage 가 href 에 HTML 이스케이프를 적용한다.
function fail(c: Context, status: number, message: string, code: string) {
  if (isFormRequest(c)) {
    return c.body(
      renderErrorPage(status, message, c.req.header("referer") || "/"),
      status as 400,
      { "Content-Type": "text/html; charset=utf-8" },
    );
  }
  return problemResponse(c, status, message, code);
}

/** 폼 또는 JSON 본문. 읽지 못하면 비어 있는 것으로 본다. */
export async function readBody(c: Context): Promise<unknown> {
  const type = c.req.header("content-type") ?? "";
  try {
    if (type.includes("application/json")) return await c.req.json();
    if (type.includes("application/x-www-form-urlencoded")) {
      return await c.req.parseBody();
    }
  } catch {
    // 깨진 본문은 값이 없는 것과 같다.
  }
  return {};
}

export const reportPdf = publicFactory
  .createApp()
  .post("/", guard, async (c) => {
    const { html, filename, token, baseUrl } = reportPdfBody.parse(
      await readBody(c),
    );

    // 토큰 없는 요청과 잘못된 토큰도 모두 세도록 다른 검사보다 먼저 센다.
    const ip = getClientIp({ headers: nodeHeaders(c) });
    if (!ip) {
      return fail(c, 400, "요청 위치를 확인할 수 없어요.", "CLIENT_IP_MISSING");
    }
    if (
      !(await takeIpAttempt(c.var.supabaseAdmin(), ip, REPORT_PDF_IP_LIMIT))
    ) {
      return fail(
        c,
        429,
        "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.",
        REPORT_PDF_ERROR.RATE_LIMITED,
      );
    }

    if (!token) {
      return fail(c, 401, "로그인이 필요합니다.", PROBLEM_CODE.UNAUTHENTICATED);
    }

    const { data: userData, error: userError } = await c.var
      .supabaseAdmin()
      .auth.getUser(token);
    if (userError || !userData?.user?.id) {
      return fail(c, 401, "로그인이 필요합니다.", PROBLEM_CODE.UNAUTHENTICATED);
    }
    c.set("userId", userData.user.id);

    if (!rateLimiter.tryConsume(userData.user.id, Date.now())) {
      return fail(
        c,
        429,
        "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.",
        REPORT_PDF_ERROR.RATE_LIMITED,
      );
    }

    if (!html) {
      return fail(
        c,
        400,
        "html이 비어 있습니다.",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }
    if (isHtmlTooLarge(html)) {
      return fail(
        c,
        413,
        "요청 본문이 너무 큽니다.",
        REPORT_PDF_ERROR.PAYLOAD_TOO_LARGE,
      );
    }
    if (!isAllowedBaseUrl(baseUrl, process.env)) {
      return fail(
        c,
        400,
        "허용되지 않은 baseUrl입니다.",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }
    if (!filename) {
      return fail(
        c,
        400,
        "filename이 비어 있습니다.",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }

    const safeHtml = sanitizePrintHtml(html, {
      baseOrigin: new URL(baseUrl).origin,
    });
    const fileName = sanitizeFileName(filename);

    let pdf: Buffer;
    try {
      pdf = await renderReportPdf({
        html: safeHtml,
        baseUrl,
        env: process.env,
      });
    } catch (error) {
      if (error instanceof RenderQueueTimeoutError) {
        return fail(c, 503, error.message, REPORT_PDF_ERROR.RENDER_BUSY);
      }
      console.error("[report-pdf] 렌더 실패:", error);
      return fail(
        c,
        500,
        "PDF 생성 중 오류가 발생했습니다.",
        PROBLEM_CODE.INTERNAL_ERROR,
      );
    }

    return c.body(new Uint8Array(pdf), 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": buildContentDispositionHeader(fileName),
      "Content-Length": String(pdf.length),
      "Cache-Control": "no-store",
    });
  })
  .all("/", methodNotAllowed("POST"));
