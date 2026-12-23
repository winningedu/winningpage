// 리포트 PDF 생성 계약. POST /api/report-pdf 의 요청 본문 스키마와 오류 code.
// 브라우저는 fetch 가 아니라 숨김 form 최상위 내비게이션으로 부른다(apps/web/src/lib/report/downloadReportPdf.ts).
// 그래서 토큰은 Authorization 헤더가 아니라 token 필드로 오고, 폼 요청의 오류는 problem 이 아니라 HTML 오류 페이지다.

import { z } from "zod";

/** 문자열이 아니거나 없는 필드는 빈 문자열로 본다(옛 핸들러와 같다). 비어 있는 값의 거절은 라우트가 한다. */
export const reportPdfBody = z.object({
  html: z.string().catch(""),
  filename: z.string().catch(""),
  token: z.string().catch(""),
  baseUrl: z.string().catch(""),
});

export const REPORT_PDF_ERROR = {
  PAYLOAD_TOO_LARGE: "REPORT_PDF_PAYLOAD_TOO_LARGE",
  RATE_LIMITED: "REPORT_PDF_RATE_LIMITED",
  RENDER_BUSY: "REPORT_PDF_RENDER_BUSY",
} as const;
