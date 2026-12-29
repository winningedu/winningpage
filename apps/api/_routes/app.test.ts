// Hono 루트 앱의 라우트 표 가드. 메서드 라우트의 첫 미들웨어가 인증인지, 경로마다 405 와 맞는 Allow 가 있는지,
// vercel.json 이 옮긴 경로만 새 진입 함수로 보내는지 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { isAuthMiddleware, routeAuth } from "#api/_lib/hono/admin.js";
import { app } from "#api/_routes/app.js";
import { cron60 } from "#api/_routes/cron/app-60.js";
import { cron300 } from "#api/_routes/cron/app-300.js";

const methodRoutes = app.routes.filter((route) => route.method !== "ALL");
const routePaths = [...new Set(methodRoutes.map((route) => route.path))];

// 메뉴 권한 없이 여는 관리자 경로와 그 이유. 나머지 /api/admin 메서드 라우트는 admin({ permission: { key } }) 가 첫 미들웨어다.
const ADMIN_AUTH_ALLOWLIST: Record<string, ReturnType<typeof routeAuth>> = {
  // 모든 관리자가 자기 권한 맵을 읽어야 어느 메뉴가 열리는지 정한다(admin/me.ts).
  "/api/admin/me/permissions": { auth: "admin", permission: "none" },
  // 초대받은 사람은 아직 관리자가 아니라 본인 행을 활성화할 때 user() 로 인증한다(admin/me.ts).
  "/api/admin/me/activate": { auth: "user" },
};

// GET 이 있어도 HEAD 를 받지 않는 경로. Hono 는 HEAD 를 GET 핸들러로 보내므로 라우트가 직접 405 로 막는다.
// NICE 본인확인 콜백: HEAD 가 NICE 결과를 조회하고 행을 pending 에서 옮기면 사용자의 실제 GET 이 already_processed 가 된다(account/nice-identity-callback.ts).
const NO_HEAD_PATHS = new Set([
  "/api/nice-identity-callback",
  // 성장설계 설문 GET 은 만료된 미완 회차를 보관 처리하는 쓰기를 한다(growth/survey.ts).
  "/api/growth/survey",
  // 카카오 콜백: HEAD 가 인가 코드를 써 버리거나 연결 행을 넣으면 사용자의 실제 GET 이 실패한다(auth/kakao/callback.ts).
  "/api/auth/kakao/callback",
  // 카카오 연결 끊기 웹훅: HEAD 하나로 연결 행이 지워지지 않게 GET, POST 만 받는다(auth/kakao/unlink-webhook.ts).
  "/api/auth/kakao/unlink-webhook",
]);

// 경로 패턴을 실제 주소로. 값은 검증 전에 끝나는 검사(405, rewrite)에만 쓰므로 아무 글자나 된다.
const samplePath = (pattern: string) => pattern.replace(/:[A-Za-z]+/g, "1");

describe("라우트 표", () => {
  test("옮긴 관리자 라우트가 있다", () => {
    expect(routePaths.length).toBeGreaterThan(0);
  });

  test("메서드 라우트마다 첫 미들웨어가 인증(admin 또는 user)이다", () => {
    const seen = new Set<string>();
    const missing: string[] = [];
    for (const route of methodRoutes) {
      const key = `${route.method} ${route.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!isAuthMiddleware(route.handler)) missing.push(key);
    }
    expect(missing).toEqual([]);
  });

  test("관리자 메서드 라우트는 첫 미들웨어가 메뉴 권한을 거는 admin() 이고, 허용 목록만 예외다", () => {
    // 라우트 표는 미들웨어와 핸들러를 한 줄씩 담으므로 메서드와 경로마다 첫 줄이 첫 미들웨어다.
    const seen = new Set<string>();
    const wrong: string[] = [];
    for (const route of methodRoutes) {
      if (
        !route.path.startsWith("/api/admin/") &&
        !route.path.startsWith("/api/goal/admin/") &&
        !(route.path in ADMIN_AUTH_ALLOWLIST)
      ) {
        continue;
      }
      const key = `${route.method} ${route.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const expected = ADMIN_AUTH_ALLOWLIST[route.path] ?? {
        auth: "admin",
        permission: "menu",
      };
      const actual = routeAuth(route.handler);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        wrong.push(`${route.method} ${route.path}: ${JSON.stringify(actual)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test("관리자 인증 허용 목록의 경로는 실제 라우트 표에 있다", () => {
    for (const path of Object.keys(ADMIN_AUTH_ALLOWLIST)) {
      expect(routePaths).toContain(path);
    }
  });

  test.each(routePaths)(
    "%s 는 405 와 등록한 메서드의 Allow 를 준다",
    async (pattern) => {
      const methods = [
        ...new Set(
          methodRoutes
            .filter((route) => route.path === pattern)
            .map((route) => route.method),
        ),
      ];
      const expected = [
        ...methods,
        ...(methods.includes("GET") && !NO_HEAD_PATHS.has(pattern)
          ? ["HEAD"]
          : []),
      ].sort();
      const response = await app.request(samplePath(pattern), {
        method: "OPTIONS",
      });
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe(expected.join(", "));
    },
  );
});

const REPO_ROOT = path.join(import.meta.dirname, "../../..");
const vercelJson = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, "vercel.json"), "utf8"),
) as {
  rewrites: { source: string; destination: string }[];
  crons: { path: string }[];
};
const apiRewrites = vercelJson.rewrites
  .filter((rewrite) => rewrite.source.startsWith("/api/"))
  .map((rewrite) => ({
    ...rewrite,
    pattern: new RegExp(`^${rewrite.source}$`),
  }));
const destinationOf = (url: string) =>
  apiRewrites.find(({ pattern }) => pattern.test(url))?.destination;

// maxDuration 이 있는 옮긴 경로. 없으면 /api/app 으로 간다(30초는 api/app-30, 60초는 api/app-60).
const MIGRATED_30: string[] = [
  "/api/admin/knowledge-search",
  "/api/selfeval/reports",
  "/api/selfeval/session",
];
const MIGRATED_60: string[] = [
  "/api/admin/knowledge-dedupe",
  "/api/admin/knowledge-eval",
  "/api/admin/premium-book/apply",
  "/api/goal/admin/cuts/backfill",
  "/api/growth/collect",
  "/api/growth/report",
  "/api/inquiry/evaluate-report",
  "/api/inquiry/plan-report",
  "/api/inquiry/recommend-topics",
  "/api/performance/admin-embed",
  "/api/performance/analyze-guide",
  "/api/performance/design-report",
  "/api/performance/evaluate",
  "/api/performance/recommend-topics",
  "/api/selfeval/analyze",
  "/api/selfeval/finalize",
  "/api/selfeval/manual-logs",
  "/api/selfeval/pick-records",
  "/api/selfeval/report",
  "/api/selfeval/verify",
  "/api/selfeval/write",
];
const entryFor = (pattern: string) =>
  MIGRATED_30.includes(pattern)
    ? "/api/app-30"
    : MIGRATED_60.includes(pattern)
      ? "/api/app-60"
      : "/api/app";

describe("vercel.json rewrite", () => {
  test("옮긴 경로는 끝 슬래시와 관계없이 자기 진입 함수로 간다", () => {
    const misrouted = routePaths.flatMap((pattern) =>
      [samplePath(pattern), `${samplePath(pattern)}/`]
        .filter((url) => destinationOf(url) !== entryFor(pattern))
        .map((url) => `${url} -> ${destinationOf(url)}`),
    );
    expect(misrouted).toEqual([]);
  });

  test("자료함과 진입 경로는 catch-all 이 아니라 제 도메인 줄로 간다", () => {
    const paths = routePaths
      .filter((pattern) =>
        /^\/api\/(console|premium)\/(materials|entry)/.test(pattern),
      )
      .map(samplePath);
    expect(paths.length).toBeGreaterThan(0);
    const catchAll = apiRewrites.at(-1);
    expect(
      paths.filter(
        (url) =>
          apiRewrites.find(({ pattern }) => pattern.test(url)) === catchAll,
      ),
    ).toEqual([]);
  });

  test("알림함 경로는 catch-all 이 아니라 premium 줄로 간다", () => {
    const url = "/api/premium/notifications";
    expect(routePaths).toContain(url);
    expect(apiRewrites.find(({ pattern }) => pattern.test(url))).not.toBe(
      apiRewrites.at(-1),
    );
  });

  test("옵션 상담 요청 경로는 catch-all 이 아니라 premium 줄로 간다", () => {
    const url = "/api/premium/consult-request/option";
    expect(routePaths).toContain(url);
    expect(apiRewrites.find(({ pattern }) => pattern.test(url))).not.toBe(
      apiRewrites.at(-1),
    );
  });

  test.each([
    "/api/premium/children",
    "/api/premium/my-services",
    "/api/premium/report",
  ])("%s 는 catch-all 이 아니라 premium 줄로 간다", (url) => {
    expect(routePaths).toContain(url);
    expect(apiRewrites.find(({ pattern }) => pattern.test(url))).not.toBe(
      apiRewrites.at(-1),
    );
  });

  test("콘솔 학습진단 PDF 는 Chromium 을 따로 쓰는 report-pdf 진입 함수로 가고 점 구간은 걸리지 않는다", () => {
    expect({
      pdf: destinationOf("/api/console/coaching/report-pdf"),
      pdfSlash: destinationOf("/api/console/coaching/report-pdf/"),
      report: destinationOf("/api/console/coaching/report"),
    }).toEqual({
      pdf: "/api/report-pdf",
      pdfSlash: "/api/report-pdf",
      report: "/api/app",
    });
    expect(["/api/app", "/api/report-pdf"]).not.toContain(
      destinationOf("/api/console/coaching/../report-pdf"),
    );
  });

  test("모르는 관리자 경로도 Hono 진입 함수로 가고 시간 한도 경로는 유지한다", () => {
    expect({
      unknown: destinationOf("/api/admin/does-not-exist"),
      nested: destinationOf("/api/admin/coupons-x/y"),
      knowledgeSearch: destinationOf("/api/admin/knowledge-search"),
      premiumBookApply: destinationOf("/api/admin/premium-book/apply"),
      goalAdmin: destinationOf("/api/goal/admin/cuts/backfill"),
      goalAdminUnknown: destinationOf("/api/goal/admin/does-not-exist"),
    }).toEqual({
      unknown: "/api/app",
      nested: "/api/app",
      knowledgeSearch: "/api/app-30",
      premiumBookApply: "/api/app-60",
      goalAdmin: "/api/app-60",
      goalAdminUnknown: "/api/app",
    });
  });

  test("관리자 경로의 점 구간은 새 진입 함수 rewrite 에 걸리지 않는다", () => {
    const dotted = [
      "/api/admin/../goal",
      "/api/admin/..",
      "/api/admin/x/../y",
      "/api/goal/admin/../student",
      "/api/goal/admin/cuts/../../timer",
    ];
    const hijacked = dotted.filter((url) =>
      destinationOf(url)?.startsWith("/api/app"),
    );
    expect(hijacked).toEqual([]);
  });

  test("점 구간이 있는 경로는 새 진입 함수 rewrite 에 걸리지 않는다", () => {
    const dotted = [
      "/api/admin/coupons/../members",
      "/api/admin/coupons/./user-search",
      "/api/admin/coupons/..",
      "/api/admin/./coupons",
      "/api/selfeval/../session",
      "/api/selfeval/./reports",
      "/api/selfeval/reports/..",
      "/api/qna/../goal",
      "/api/qna/posts/..",
      "/api/checkout/../goal",
      "/api/checkout/order/..",
    ];
    expect(
      dotted.filter((url) => destinationOf(url)?.startsWith("/api/app")),
    ).toEqual([]);
  });
});

// 결제 라우트 네 개는 토스 승인(60초)과 주문 재조회(60초)가 이어져 시간 한도 진입 함수가 아니라 /api/app 으로 간다.
const PAYMENT_AUTH: Record<string, ReturnType<typeof routeAuth>> = {
  "/api/complete-refund": { auth: "admin", permission: "menu" },
  "/api/confirm-payment": { auth: "user" },
  "/api/request-enrollment": { auth: "user" },
  "/api/toss-webhook": { auth: "none" },
};

describe("결제 라우트", () => {
  test.each(Object.keys(PAYMENT_AUTH))(
    "%s 는 POST 라우트이고 첫 미들웨어가 정해진 인증이다",
    (pattern) => {
      const route = methodRoutes.find(
        (r) => r.method === "POST" && r.path === pattern,
      );
      expect(route).toBeDefined();
      expect(routeAuth(route?.handler)).toEqual(PAYMENT_AUTH[pattern]);
    },
  );

  test.each(Object.keys(PAYMENT_AUTH))(
    "%s 는 끝 슬래시와 관계없이 /api/app 으로 간다(app-30, app-60 이 아니다)",
    (pattern) => {
      expect(destinationOf(pattern)).toBe("/api/app");
      expect(destinationOf(`${pattern}/`)).toBe("/api/app");
    },
  );

  test("점 구간이 있는 결제 경로는 rewrite 에 걸리지 않는다", () => {
    expect(
      destinationOf("/api/confirm-payment/../change-phone")?.startsWith(
        "/api/app",
      ),
    ).not.toBe(true);
  });
});

describe("모르는 /api 경로", () => {
  test("catch-all rewrite 는 Hono 진입 함수로 가고 점 구간은 받지 않는다", () => {
    const catchAll = apiRewrites.at(-1);
    expect(catchAll).toEqual({
      source: "/api/((?!(?:.*/)?\\.\\.?(?:/|$)).*)",
      destination: "/api/app",
      pattern: expect.any(RegExp),
    });
    expect(
      ["/api/change-phone", "/api/.well-known/x", "/api/foo..bar"].map((url) =>
        destinationOf(url),
      ),
    ).toEqual(["/api/app", "/api/app", "/api/app"]);
    expect(
      ["/api/goal/../change-phone", "/api/./x", "/api/.."].map((url) =>
        destinationOf(url),
      ),
    ).toEqual([undefined, undefined, undefined]);
  });

  test("등록하지 않은 경로는 problem 404 NOT_FOUND 다", async () => {
    const response = await app.request("/api/nonexistent", { method: "GET" });
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(await response.json()).toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
  });

  test.each(["__proto__", "constructor", "toString"])(
    "프로토타입 키 %s 도 404 다",
    async (key) => {
      const response = await app.request(`/api/${key}`, { method: "GET" });
      expect(response.status).toBe(404);
    },
  );
});

// 크론 경로는 두 함수로 간다. growth-resume 은 다른 실행이 이어받는 시간(CLAIM_STALE_SECONDS 120초)이
// 함수가 60초 안에 끝난다는 전제라 60초 쪽에 둔다. rewrite 가 빠지면 catch-all 이 api/app 으로 보내 조용히 404 다.
const CRON_APPS = { "/api/cron-300": cron300, "/api/cron-60": cron60 };
const CRON_60_PATHS = [
  "/api/cron/growth-resume",
  "/api/performance/cleanup-attachments",
  "/api/performance/embed-session-vectors",
];
const cronPaths = vercelJson.crons.map((cron) => cron.path);
const dispatcherPaths = (dispatcher: typeof cron60) =>
  dispatcher.routes.map((route) => route.path);
const destinationFor = (cronPath: string) =>
  CRON_60_PATHS.includes(cronPath) ? "/api/cron-60" : "/api/cron-300";

describe("크론 진입 함수", () => {
  test("두 분배기의 경로를 합치면 vercel.json crons 경로와 같다", () => {
    expect(Object.values(CRON_APPS).flatMap(dispatcherPaths).sort()).toEqual(
      [...cronPaths].sort(),
    );
  });

  test.each(cronPaths)(
    "%s 는 rewrite 로 맞는 함수에 가고 그 분배기에 있다",
    (cronPath) => {
      const destination = destinationFor(cronPath);
      expect(destinationOf(cronPath)).toBe(destination);
      expect(dispatcherPaths(CRON_APPS[destination])).toContain(cronPath);
    },
  );

  test.each(cronPaths)(
    "%s 는 분배기를 거쳐도 비밀값이 없으면 401, HEAD 는 405 다",
    async (cronPath) => {
      const dispatcher = CRON_APPS[destinationFor(cronPath)];
      expect((await dispatcher.request(cronPath)).status).toBe(401);
      expect(
        (await dispatcher.request(cronPath, { method: "HEAD" })).status,
      ).toBe(405);
    },
  );
});

describe("api/ 직속 진입 함수", () => {
  const apiDir = path.join(REPO_ROOT, "api");
  const listFiles = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((entry) =>
        entry.isDirectory()
          ? listFiles(path.join(dir, entry.name))
          : [path.join(dir, entry.name)],
      );

  test("Hono 진입 함수(크론 분배기 포함)와 report-pdf 외에는 두지 않는다", () => {
    const allowed = [
      "app.ts",
      "app-30.ts",
      "app-60.ts",
      "cron-300.ts",
      "cron-60.ts",
      // Chromium 메모리를 AI 핸들러와 한 인스턴스에서 나눠 쓰지 않는다
      "report-pdf.ts",
    ];
    const standalone = listFiles(apiDir)
      .map((file) => path.relative(apiDir, file).split(path.sep).join("/"))
      .filter(
        (rel) =>
          /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(rel) &&
          !rel.includes(".test.") &&
          !rel.startsWith("_lib/") &&
          !rel.startsWith("_routes/"),
      )
      .sort();
    expect(standalone).toEqual([...allowed].sort());
  });
});

describe("끝 슬래시", () => {
  test("옮긴 모든 관리자 경로의 끝 슬래시 주소는 모든 메서드에 없는 주소와 같은 problem 404 다", async () => {
    const request = (url: string, method: string) =>
      app.request(url, { method, headers: { authorization: "Bearer x" } });
    const unknown = await request("/api/admin/does-not-exist", "GET");
    expect(unknown.status).toBe(404);
    const expected = await unknown.json();
    const wrong: string[] = [];
    for (const pattern of routePaths) {
      for (const method of ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE"]) {
        const url = `${samplePath(pattern)}/`;
        const response = await request(url, method);
        const body = method === "HEAD" ? expected : await response.json();
        if (response.status !== 404 || response.headers.has("allow")) {
          wrong.push(`${method} ${url} -> ${response.status}`);
        } else if (JSON.stringify(body) !== JSON.stringify(expected)) {
          wrong.push(`${method} ${url} body`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
