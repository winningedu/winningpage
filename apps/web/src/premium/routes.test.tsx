// 프리미엄 사이트에서 닫는 경로와, 꺼져 있을 때 라우트가 그대로인지 고정한다.
import type { PremiumReport } from "@winning/shared/premium/myServices.js";
import { matchRoutes, type RouteObject } from "react-router";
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

describe("프리미엄 홈과 게시판 라우트", () => {
  const matched = (path: string) =>
    matchRoutes(app.routes, path)?.at(-1)?.route;

  it.each([
    "/",
    "/mypage",
    "/app/goal",
    "/app/performance",
    "/app/selfeval",
    "/app/inquiry",
  ])("%s 는 이용 안내의 문 아래에 있다(COM-002, MTR-001)", async (path) => {
    const { default: AccessGate } = await import("@/premium/AccessGate");
    const chain = matchRoutes(app.routes, path)?.map((m) => m.route);
    expect(chain?.some((r) => r.Component === AccessGate)).toBe(true);
  });

  it("첫 화면은 프리미엄 홈이다(HOME-001)", async () => {
    const { default: Home } = await import("@/premium/Home");
    expect(matched("/")?.Component).toBe(Home);
  });

  it.each([
    "/app/learning-diagnosis/survey",
    "/app/goal",
    "/app/growth",
    "/app/performance",
    "/app/inquiry",
    "/app/selfeval",
    "/mypage",
    "/info/column",
    "/premium/materials",
    "/premium/reports",
    "/premium/options",
    "/premium/my",
    "/premium/overview",
  ])("홈 칸의 이동 주소 %s 가 라우터에 있다", (path) => {
    expect(matched(path)).toBeDefined();
    expect(matched(path)?.path).not.toBe("*");
  });

  it("정기 리포트 주소는 옵션 항목을 뺀 자료함을 연다", async () => {
    const { default: Materials } = await import("@/premium/Materials");
    const route = matchRoutes(app.routes, "/premium/reports")?.at(-1)?.route;
    expect(route?.element).toMatchObject({
      type: Materials,
      props: { view: "regular" },
    });
  });

  it("옵션 서비스 주소는 옵션 항목만 둔 화면을 연다", async () => {
    const { default: Materials } = await import("@/premium/Materials");
    const route = matchRoutes(app.routes, "/premium/options")?.at(-1)?.route;
    expect(route?.element).toMatchObject({
      type: Materials,
      props: { view: "options" },
    });
  });

  it.each([
    "diagnosis",
    "goal",
    "growth",
    "performance",
    "selfeval",
    "inquiry",
  ])(
    "MY서비스의 %s 보기는 프리미엄 사이트 안에서 열린다(MY-006)",
    async (service) => {
      const { reportPath } = await import("@/premium/reportPath");
      const report = { service, id: "r1", completedAt: "" } as PremiumReport;
      for (const parentOfId of [undefined, "c1"]) {
        // 주소의 물음표 뒤는 라우트를 고르지 않는다.
        const [path = ""] = reportPath(report, parentOfId).split("?");
        expect(matched(path), path).toBeDefined();
        expect(matched(path)?.path, path).not.toBe("*");
      }
    },
  );

  it("리포트 화면은 사이트 머리글 아래에 있고 서비스 옆 메뉴를 거치지 않는다", async () => {
    const { default: Report } = await import("@/premium/Report");
    const { default: SiteLayout } = await import("@/components/SiteLayout");
    const { default: GoalAppLayout } = await import(
      "@/components/goal/GoalAppLayout"
    );
    const { requireGoalAccessMiddleware, requireGoalOnboardingDoneMiddleware } =
      await import("@/lib/routeMiddleware");
    const chain = (path: string) =>
      matchRoutes(app.routes, path)?.map((m) => m.route) ?? [];

    const stored = chain("/premium/my/reports/growth/g1");
    expect(stored.at(-1)?.Component).toBe(Report);
    for (const route of [stored, chain("/premium/my/reports/goal")]) {
      expect(route.some((r) => r.Component === SiteLayout)).toBe(true);
      expect(route.some((r) => r.Component === GoalAppLayout)).toBe(false);
    }
    expect(
      chain("/premium/my/reports/goal").flatMap((r) => r.middleware ?? []),
    ).toEqual([
      requireGoalAccessMiddleware,
      requireGoalOnboardingDoneMiddleware,
    ]);
  });

  it("교육칼럼 목록과 글은 기존 화면이 열린다(BRD-001, BRD-002)", () => {
    const paths_ = ["/info/column", "/info/column/list", "/info/column/:id"];
    expect(paths(app.routes)).toEqual(expect.arrayContaining(paths_));
  });

  it("글쓰기 경로가 없다. 쓰기는 본사 어드민에만 있다(BRD-003)", () => {
    const premium = paths(app.routes);
    expect(premium.filter((p) => p.startsWith("/info/column"))).toEqual([
      "/info/column",
      "/info/column/list",
      "/info/column/:id",
    ]);
    expect(premium.filter((p) => p.startsWith("/admin"))).toEqual([]);
  });
});

describe("본 사이트와 스쿨멘토 라우터(MTR-001)", () => {
  it.each(["winning", "schoolmentor"])(
    "%s 는 멘토 안내를 거는 문 없이 기존 라우트를 그대로 쓴다",
    async (site) => {
      vi.stubEnv("VITE_SITE", site);
      vi.stubEnv("VITE_PREMIUM_SITE", "");
      vi.resetModules();
      const { allRoutes, routes } = await import("@/App");
      expect(routes).toBe(allRoutes);
    },
    120_000,
  );
});
