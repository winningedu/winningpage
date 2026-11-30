import type { RouteLoader } from "./dispatch.js";

// 라우트 키(/api/ 뒤 경로)별 핸들러 지연 로더. 정적 문자열 지정자여야 Vercel 파일 추적기가 따라간다.
export const routes: Record<string, RouteLoader> = {
  "complete-refund": () => import("./complete-refund.js"),
  "confirm-payment": () => import("./confirm-payment.js"),
  "create-consult-request": () => import("./create-consult-request.js"),
  "create-service-ticket": () => import("./create-service-ticket.js"),
  "mentor-apply": () => import("./mentor-apply.js"),
  "mentor-apply-upload-url": () => import("./mentor-apply-upload-url.js"),
  "request-enrollment": () => import("./request-enrollment.js"),
  "toss-webhook": () => import("./toss-webhook.js"),
};
