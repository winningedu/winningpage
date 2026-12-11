// POST /api/report-pdf 와 POST /api/console/coaching/report-pdf(교사 콘솔 학습진단 PDF)의 Vercel 진입 함수(Web 표준 fetch).
// Chromium 메모리를 AI 핸들러와 한 인스턴스에서 나눠 쓰지 않으려고 api/ 직속 독립 함수로 둔다(api/_routes/app.test.ts).
// 라우트 본문, 인증, 오류 모양은 api/_lib/pdf/route.ts 에 있다.

import { createRootApp } from "#api/_lib/hono/root.js";
import { reportPdf } from "#api/_lib/pdf/route.js";
import { coachingReportPdf } from "#api/_routes/console/coaching/report-pdf.js";

export const config = { runtime: "nodejs", maxDuration: 60 };

const app = createRootApp()
  .route("/api/report-pdf", reportPdf)
  .route("/api/console/coaching/report-pdf", coachingReportPdf);

export default { fetch: app.fetch };
