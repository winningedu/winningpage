import { expect, test } from "vitest";
import { isReloadUnsafePath } from "@/lib/version/unsafeRoutes";

test.each([
  "/checkout",
  "/payment/success",
  "/payment/fail",
  "/app/learning-diagnosis/survey",
  "/app/learning-diagnosis/survey/3",
  "/app/goal/onboarding/step-2",
  "/app/growth/survey",
  "/app/growth/collect",
  "/app/growth/generate",
  "/app/inquiry",
  "/app/inquiry/write",
  "/app/selfeval/new",
  "/app/selfeval/s/1/activities",
  "/app/selfeval/s/1/verify",
  "/app/performance",
  "/app/performance/abc",
  "/signup/student",
  "/signup/parent/link/code",
  "/login/kakao",
])("%s 에서는 자동으로 새로고침하지 않는다", (path) => {
  expect(isReloadUnsafePath(path)).toBe(true);
});

test.each([
  "/",
  "/pricing",
  "/login",
  "/learning-diagnosis/report/1",
  "/app/goal",
  "/app/growth/reports",
  "/app/inquiry/reports/1",
  "/app/selfeval/s/1/report",
  "/app/performance/reports",
  "/app/performance/reports/1",
  "/mypage",
])("%s 는 새로고침해도 된다", (path) => {
  expect(isReloadUnsafePath(path)).toBe(false);
});
