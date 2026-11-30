import type { RouteLoader } from "./dispatch.js";

// 라우트 키(/api/ 뒤 경로)별 핸들러 지연 로더. 정적 문자열 지정자여야 Vercel 파일 추적기가 따라간다.
export const routes: Record<string, RouteLoader> = {
  "complete-refund": () => import("./complete-refund.js"),
  "confirm-payment": () => import("./confirm-payment.js"),
  "create-consult-request": () => import("./create-consult-request.js"),
  "create-service-ticket": () => import("./create-service-ticket.js"),
  "diagnosis/access": () => import("./diagnosis/access.js"),
  "diagnosis/consume": () => import("./diagnosis/consume.js"),
  "diagnosis/submit": () => import("./diagnosis/submit.js"),
  "enrollment/join-tenant": () => import("./enrollment/join-tenant.js"),
  "enrollment/join-tenant-lookup": () =>
    import("./enrollment/join-tenant-lookup.js"),
  "enrollment/me": () => import("./enrollment/me.js"),
  "enrollment/request-change": () => import("./enrollment/request-change.js"),
  "enrollment/self-assign": () => import("./enrollment/self-assign.js"),
  "growth/plan": () => import("./growth/plan.js"),
  "growth/plan/item": () => import("./growth/plan/item.js"),
  "growth/reports": () => import("./growth/reports.js"),
  "growth/survey": () => import("./growth/survey.js"),
  "inquiry/assets": () => import("./inquiry/assets.js"),
  "inquiry/finalize": () => import("./inquiry/finalize.js"),
  "inquiry/reports": () => import("./inquiry/reports.js"),
  "inquiry/session": () => import("./inquiry/session.js"),
  "inquiry/submission": () => import("./inquiry/submission.js"),
  "mentor-apply": () => import("./mentor-apply.js"),
  "mentor-apply-upload-url": () => import("./mentor-apply-upload-url.js"),
  "request-enrollment": () => import("./request-enrollment.js"),
  "toss-webhook": () => import("./toss-webhook.js"),
};
