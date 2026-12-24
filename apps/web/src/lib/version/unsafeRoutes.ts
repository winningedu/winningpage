import { matchPath } from "react-router";

// 새로고침하면 입력이나 진행 중인 흐름이 사라지는 화면.
const UNSAFE_PATHS = [
  // 결제
  "/checkout",
  "/payment/success",
  "/payment/fail",
  // 진단, 설문, 답안 작성
  "/app/learning-diagnosis/survey/*",
  "/app/goal/onboarding/*",
  "/app/growth/survey",
  "/app/growth/collect",
  "/app/growth/generate",
  "/app/inquiry",
  "/app/inquiry/write",
  "/app/selfeval/new",
  "/app/selfeval/s/:sessionId/activities",
  "/app/selfeval/s/:sessionId/verify",
  "/app/performance",
  "/app/performance/:sessionId",
  // 단계 사이 입력값을 메모리에만 든 가입 흐름
  "/signup/*",
  "/login/kakao",
];

export function isReloadUnsafePath(pathname: string): boolean {
  // "/app/performance/:sessionId" 는 보관함(/app/performance/reports)을 잡지 않아야 한다.
  if (pathname === "/app/performance/reports") return false;
  return UNSAFE_PATHS.some((pattern) => matchPath(pattern, pathname) !== null);
}
