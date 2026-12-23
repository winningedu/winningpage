// POST /api/console/coaching/report-pdf 계약. 학습진단 리포트 PDF 내려받기(교사 콘솔).
// 브라우저는 fetch 가 아니라 숨김 form 최상위 내비게이션으로 부른다(apps/web/src/lib/report/downloadReportPdf.ts).
// 그래서 토큰은 Authorization 헤더가 아니라 token 필드로 오고(콘솔 인증이 읽는다, 이 스키마에는 없다), 폼 요청의 오류는 problem 이 아니라 HTML 오류 페이지다.
// 열람자 이름과 로그인 아이디는 받지 않는다. 서버가 인증한 행위자에서 읽는다. 서비스는 학습진단 하나뿐이라 service 필드가 없다.

import { z } from "zod";

export const coachingReportPdfBodySchema = z.object({
  studentId: z.uuid(),
  /** 클라이언트가 만든 인쇄 문서. 크기와 허용 baseUrl 은 라우트가 거른다. */
  html: z.string().min(1),
  filename: z.string().min(1),
  baseUrl: z.string().min(1),
  /** X-Time-Zone 헤더를 실을 수 없는 폼 제출용. 헤더가 있으면 헤더를 쓴다. */
  timeZone: z.string().optional(),
});
