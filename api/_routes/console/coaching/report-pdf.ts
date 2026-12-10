// POST /api/console/coaching/report-pdf (application/x-www-form-urlencoded: studentId, html, filename, token, baseUrl, timeZone)
//
// 교사 콘솔 리포트 보기의 학습진단 PDF 내려받기. 리포트 보기를 열 수 있는 사람(담당 담임, 학교 관리자, 본사 대행)이 받을 수 있고
// 읽기 전용 대행은 POST 라 403 READ_ONLY_PROXY 다(allowReadOnlyProxy 를 켜지 않는다).
// 서버가 정하는 것: 열람 범위(범위 밖은 리포트 보기와 같은 404), 저장된 학습진단 리포트 유무(404 NO_REPORT), 감사 행, 열람자 워터마크.
// 감사 행(export, coachingReportPdf)을 PDF 를 만들기 전에 남기고, 남기지 못하면 500 이라 PDF 를 주지 않는다.
// 한계: html 은 클라이언트가 만든 문서라 그 내용이 이 학생의 리포트인지는 서버가 확인하지 못한다.
//
// 진입 함수 api/report-pdf.ts 가 이 앱을 루트 앱에 붙인다(Chromium 메모리 분리와 60초 한도, vercel.json rewrite).
// 오류 모양과 한도는 api/_lib/pdf/route.ts 와 같다: 폼 요청은 HTML 오류 페이지, 그 밖은 problem.

import { coachingReportPdfBodySchema } from "../../../../shared/console/coaching/report-pdf.js";
import { COACHING_ERROR } from "../../../../shared/console/contract.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { zodIssuesToErrors } from "../../../../shared/http/problem.js";
import { REPORT_PDF_ERROR } from "../../../../shared/report-pdf/contract.js";
import { ymdIn } from "../../../../src/lib/time/day.js";
import { isValidTimeZone } from "../../../../src/lib/time/zone.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { loadServiceUsage } from "../../../_lib/console/serviceUsage.js";
import { requireScopedEnrollment } from "../../../_lib/console/studentScope.js";
import type { ConsoleActor } from "../../../_lib/console/types.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import {
  methodNotAllowed,
  ProblemError,
  validationFailed,
} from "../../../_lib/hono/problem.js";
import { nodeHeaders } from "../../../_lib/hono/request.js";
import { takeIpAttempt } from "../../../_lib/ipAttempt.js";
import { renderReportPdf } from "../../../_lib/pdf/render.js";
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
} from "../../../_lib/pdf/report.js";
import { isFormRequest, readBody } from "../../../_lib/pdf/route.js";
import { injectWatermark } from "../../../_lib/pdf/watermark.js";
import { getClientIp } from "../../../_lib/phoneCode.js";
import { createSupabaseAdmin } from "../../../_lib/supabaseAdmin.js";
import type { Db } from "../../../_lib/types.js";
import { loadServiceReport } from "./report.js";

const guard = consoleAuth({
  formToken: true,
  unhandledMessage: "PDF 생성 중 오류가 발생했습니다.",
  logLabel: "[console/coaching/report-pdf]",
  headers: { "Cache-Control": "no-store" },
});

// api/_lib/pdf/route.ts 와 같은 한도다. 사용자당 1분 5회는 인스턴스 로컬이고, IP 한도는 잘못된 토큰의 인증 호출을 막는 앞단이다.
const rateLimiter = createSlidingWindowRateLimiter(
  REPORT_PDF_RATE_LIMIT_MAX,
  REPORT_PDF_RATE_LIMIT_WINDOW_MS,
);
const REPORT_PDF_IP_LIMIT = {
  scope: "console-report-pdf",
  max: 60,
  windowSeconds: 60,
};

// 폼 제출은 응답이 새 문서로 그려지므로 problem JSON 대신 HTML 오류 페이지로 바꾼다(api/_lib/pdf/route.ts fail 과 같은 이유).
const formErrorPage = consoleFactory.createMiddleware(async (c, next) => {
  await next();
  if (c.res.status < 400 || !isFormRequest(c)) return;
  const problem = (await c.res.clone().json()) as { detail?: string };
  c.res = new Response(
    renderErrorPage(
      c.res.status,
      problem.detail ?? "PDF 생성 중 오류가 발생했습니다.",
      c.req.header("referer") || "/",
    ),
    {
      status: c.res.status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
});

const ipLimit = consoleFactory.createMiddleware(async (c, next) => {
  const ip = getClientIp({ headers: nodeHeaders(c) });
  if (!ip) {
    throw new ProblemError(
      400,
      "요청 위치를 확인할 수 없어요.",
      "CLIENT_IP_MISSING",
    );
  }
  if (!(await takeIpAttempt(createSupabaseAdmin(), ip, REPORT_PDF_IP_LIMIT))) {
    throw new ProblemError(
      429,
      "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.",
      REPORT_PDF_ERROR.RATE_LIMITED,
    );
  }
  await next();
});

/** 워터마크 이름. GET /api/console/me 의 teacher?.name ?? tenant.name 과 같은 값이다. */
async function viewerName(admin: Db, actor: ConsoleActor): Promise<string> {
  if (actor.teacherId) {
    const { data, error } = await admin
      .from("teachers")
      .select("name")
      .eq("id", actor.teacherId)
      .maybeSingle();
    if (error || !data) throw new Error("teacher read failed");
    return data.name;
  }
  const { data, error } = await admin
    .from("tenants")
    .select("name")
    .eq("id", actor.tenantId)
    .maybeSingle();
  if (error || !data) throw new Error("tenant read failed");
  return data.name;
}

export const coachingReportPdf = consoleFactory
  .createApp()
  .post("/", formErrorPage, ipLimit, guard, async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const parsed = coachingReportPdfBodySchema.safeParse(await readBody(c));
    if (!parsed.success) {
      return validationFailed(c, zodIssuesToErrors(parsed.error.issues));
    }
    const { studentId, html, filename, baseUrl } = parsed.data;

    // 날짜는 열람자 시간대로 자른다. 헤더가 없으면 폼 필드, 둘 다 없거나 틀리면 기본값 없이 거절한다.
    const timeZone = c.var.timeZone ?? (parsed.data.timeZone || undefined);
    if (timeZone === undefined) {
      throw new ProblemError(
        400,
        "시간대가 필요합니다.",
        PROBLEM_CODE.TIME_ZONE_REQUIRED,
      );
    }
    if (!isValidTimeZone(timeZone)) {
      throw new ProblemError(
        400,
        "올바른 시간대 이름이 아닙니다.",
        PROBLEM_CODE.INVALID_TIME_ZONE,
      );
    }

    if (!rateLimiter.tryConsume(c.var.userId ?? "", Date.now())) {
      throw new ProblemError(
        429,
        "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.",
        REPORT_PDF_ERROR.RATE_LIMITED,
      );
    }
    if (isHtmlTooLarge(html)) {
      throw new ProblemError(
        413,
        "요청 본문이 너무 큽니다.",
        REPORT_PDF_ERROR.PAYLOAD_TOO_LARGE,
      );
    }
    if (!isAllowedBaseUrl(baseUrl, process.env)) {
      throw new ProblemError(
        400,
        "허용되지 않은 baseUrl입니다.",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }

    await requireScopedEnrollment(admin, actor, studentId, {
      includeExtra: true,
    });
    const used =
      (await loadServiceUsage(admin, [studentId])).get(studentId) ?? [];
    const report = used.includes("diagnosis")
      ? await loadServiceReport(admin, "diagnosis", studentId)
      : null;
    if (!report) {
      throw new ProblemError(
        404,
        "열람할 리포트가 없습니다.",
        COACHING_ERROR.NO_REPORT,
      );
    }

    const name = await viewerName(admin, actor);
    // 던지면 500 이라 기록 없는 PDF 는 나가지 않는다.
    await writeConsoleAuditLog(
      { ...c.var, console: actor },
      {
        action: "export",
        resourceKey: "coachingReportPdf",
        targetId: studentId,
        meta: { service: "diagnosis" },
      },
    );

    const safeHtml = injectWatermark(
      sanitizePrintHtml(html, { baseOrigin: new URL(baseUrl).origin }),
      {
        name,
        loginId: actor.loginId,
        date: ymdIn(new Date(), timeZone),
      },
    );
    let pdf: Buffer;
    try {
      pdf = await renderReportPdf({
        html: safeHtml,
        baseUrl,
        env: process.env,
      });
    } catch (error) {
      if (error instanceof RenderQueueTimeoutError) {
        throw new ProblemError(
          503,
          error.message,
          REPORT_PDF_ERROR.RENDER_BUSY,
        );
      }
      throw error;
    }

    return c.body(new Uint8Array(pdf), 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": buildContentDispositionHeader(
        sanitizeFileName(filename),
      ),
      "Content-Length": String(pdf.length),
      "Cache-Control": "no-store",
    });
  })
  .all("/", methodNotAllowed("POST"));
