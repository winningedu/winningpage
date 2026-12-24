// 프리미엄 사이트에서 닫는 경로와, 꺼져 있을 때 라우트가 그대로인지 고정한다.
import type { RouteObject } from "react-router";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

function paths(routes: RouteObject[]): string[] {
  return routes.flatMap((route) => [
    ...(route.path ? [route.path] : []),
    ...paths(route.children ?? []),
  ]);
}

const CLOSED = [
  "/admin",
  "/checkout",
  "/pricing",
  "/payment-consent",
  "/payment-terms",
  "/payment-terms/order/:orderId",
  "/payment/success",
  "/payment/fail",
  "/signup",
  "/signup/student",
  "/signup/parent",
  "/premium-apply",
  "/page/premium-apply",
  "/mentor-apply",
  "/page/mentor-apply",
  "/usage-guide",
  "/service-offer",
];

let app: typeof import("@/App");

beforeAll(async () => {
  vi.stubEnv("VITE_PREMIUM_SITE", "1");
  vi.resetModules();
  app = await import("@/App");
}, 120_000);

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("프리미엄 사이트 라우터", () => {
  it("결제, 가격표, 이용신청, 가입, 어드민 경로가 없다", () => {
    const all = paths(app.allRoutes);
    const premium = paths(app.routes);

    expect(all).toEqual(expect.arrayContaining(CLOSED));
    expect(premium.filter((path) => CLOSED.includes(path))).toEqual([]);
    expect(premium.filter((path) => path.startsWith("/signup"))).toEqual([]);
    expect(premium).toEqual(
      expect.arrayContaining(["/login", "/login/kakao", "/terms", "/refund"]),
    );
    // 비밀번호 찾기와 재설정(COM-008)은 그대로 둔다.
    expect(premium).toEqual(
      expect.arrayContaining([
        "/login/find-id",
        "/login/find-password",
        "/login/reset-password",
      ]),
    );
  });

  it("서비스 안내 경로 6개는 서비스 화면으로 바로 넘긴다", () => {
    const find = (list: RouteObject[], path: string): RouteObject | undefined =>
      list
        .flatMap((r) => [r, find(r.children ?? [], path)])
        .find((r) => r?.path === path);

    for (const [path, to] of [
      ["/services/learning-diagnosis", "/app/learning-diagnosis/survey"],
      ["/services/goal", "/app/goal"],
      ["/services/performance", "/app/performance"],
      ["/services/self-assessment", "/app/selfeval"],
      ["/services/research", "/app/inquiry"],
      ["/services/growth", "/app/growth"],
    ] as const) {
      expect(find(app.routes, path)?.element, path).toMatchObject({
        props: { to },
      });
    }
  });
});
