// 진입 헤더가 온 요청은 허용 목록 밖의 모든 라우트가 거절한다. 새 라우트는 기본으로 닫혀 있다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import { describe, expect, test, vi } from "vitest";
import { app } from "#api/_routes/app.js";
import { cron60 } from "#api/_routes/cron/app-60.js";
import { cron300 } from "#api/_routes/cron/app-300.js";
import { reportPdfApp } from "#api/report-pdf.js";

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  createSupabaseAdmin: () => {
    throw new Error("거절은 DB 를 읽기 전이다.");
  },
}));

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const APPS = [app, reportPdfApp, cron60, cron300];
// "/*" 는 루트 공통 층 자신의 자리다. 표에 없는 새 주소는 "/api/nope" 가 대신한다.
const registered = [
  ...APPS.flatMap((root) =>
    [...new Set(root.routes.map((route) => route.path))]
      .filter((path) => path !== "/*")
      .map((path) => [path, root] as const),
  ),
  ["/api/nope", app] as const,
];
const ENTRY = {
  [PREMIUM_ENTRY_HEADER]: "3f2b8c1e-9d4a-4b6e-8a1c-0e5d7f9a2b3c",
};

describe("진입 헤더와 라우트 표", () => {
  test("report-pdf 두 경로와 크론도 표에 있다", () => {
    const paths = registered.map(([path]) => path);
    expect(paths).toEqual(
      expect.arrayContaining([
        "/api/report-pdf",
        "/api/console/coaching/report-pdf",
        "/api/cron/growth-resume",
      ]),
    );
  });

  test.each(registered)("%s 는 진입 헤더를 거절한다", async (path, root) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    for (const method of METHODS) {
      const response = await root.request(path.replace(/:[A-Za-z]+/g, "1"), {
        method,
        headers: ENTRY,
      });
      expect(`${method} ${response.status}`).toBe(`${method} 403`);
      if (method !== "HEAD") {
        expect(await response.json()).toMatchObject({
          code: PROBLEM_CODE.PREMIUM_ENTRY_ENDED,
        });
      }
    }
  });
});
