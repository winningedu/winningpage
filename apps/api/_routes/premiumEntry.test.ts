// 진입 헤더가 온 요청은 허용 목록 밖의 모든 라우트가 거절한다. 새 라우트는 기본으로 닫혀 있다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  PREMIUM_ENTRY_HEADER,
  PREMIUM_ENTRY_ROUTES,
} from "@winning/shared/premium/entry.js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { queriesOn } from "#api/_lib/adminRoute.testkit.js";
import {
  CONSULTANT,
  enter,
  entryDb,
  SESSION,
  STUDENT,
} from "#api/_lib/hono/entry.testkit.js";
import { app } from "#api/_routes/app.js";
import { cron60 } from "#api/_routes/cron/app-60.js";
import { cron300 } from "#api/_routes/cron/app-300.js";
import { reportPdfApp } from "#api/report-pdf.js";

// db 를 정하지 않은 테스트는 DB 를 읽기 전에 끝나야 한다.
const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  createSupabaseAdmin: () => {
    if (!state.db) throw new Error("거절은 DB 를 읽기 전이다.");
    return state.db;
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
const ENTRY = { [PREMIUM_ENTRY_HEADER]: SESSION };

const isAllowed = (method: string, path: string) =>
  PREMIUM_ENTRY_ROUTES.some((r) => r.method === method && r.path === path);

/** 가짜를 만들어 이 테스트의 DB 로 건다. */
function setDb(...args: Parameters<typeof entryDb>) {
  const db = entryDb(...args);
  state.db = db;
  return db;
}

afterEach(() => {
  state.db = null;
  vi.restoreAllMocks();
});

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
      // 허용 목록의 라우트는 로그인 확인까지 간다(토큰이 없어 401).
      const expected = isAllowed(method, path) ? 401 : 403;
      expect(`${method} ${response.status}`).toBe(`${method} ${expected}`);
      if (method !== "HEAD" && expected === 403) {
        expect(await response.json()).toMatchObject({
          code: PROBLEM_CODE.PREMIUM_ENTRY_ENDED,
        });
      }
    }
  });
});

describe("허용 목록", () => {
  test("목록의 라우트는 모두 그 메서드로 등록돼 있다", () => {
    const missing = PREMIUM_ENTRY_ROUTES.filter(
      (entry) =>
        !app.routes.some(
          (route) => route.method === entry.method && route.path === entry.path,
        ),
    );
    expect(missing).toEqual([]);
  });

  test.each(["", "abc", `${SESSION}0`])(
    "허용 라우트도 세션 번호가 '%s' 이면 DB 를 읽지 않고 거절한다",
    async (session) => {
      const res = await enter(app, "/api/performance/reports", { session });
      expect(res.body).toMatchObject({
        status: 403,
        code: PROBLEM_CODE.PREMIUM_ENTRY_ENDED,
      });
    },
  );
});

describe("진입 중의 사용자", () => {
  test("컨설턴트의 세션으로 확인하고 학생의 기록을 읽는다", async () => {
    const db = setDb("수행평가", {
      performance_sessions: () => ({ data: [], error: null }),
    });

    const res = await enter(app, "/api/performance/reports");

    expect(res.status).toBe(200);
    expect(db.rpcCalls[0]).toEqual({
      name: "fn_premium_entry_student",
      args: { p_session: SESSION, p_consultant: CONSULTANT },
    });
    const [sessions] = queriesOn(db, "performance_sessions");
    expect(sessions?.calls).toContainEqual({
      method: "eq",
      args: ["profile_id", STUDENT],
    });
    expect(JSON.stringify(db.queries)).not.toContain(CONSULTANT);
  });

  // 반 이동, 정지, 기간 끝, 세션 끝, 남의 세션, 없는 번호는 모두 DB 함수가 줄을 주지 않는 것이다.
  test("확인 함수가 줄을 주지 않으면 아무것도 읽지 않고 거절한다", async () => {
    const db = setDb(null);

    const res = await enter(app, "/api/performance/reports");

    expect(res.body).toMatchObject({
      status: 403,
      code: PROBLEM_CODE.PREMIUM_ENTRY_ENDED,
    });
    expect(db.queries).toEqual([]);
    expect(db.rpcCalls).toHaveLength(1);
  });

  test("check-service-access 도 학생 기준으로 답한다", async () => {
    const db = setDb("수행평가");

    const res = await enter(app, "/api/check-service-access", {
      method: "POST",
      body: { service_key: "suhaeng" },
    });

    expect(res.status).toBe(200);
    const asked = JSON.stringify([db.queries, db.rpcCalls.slice(1)]);
    expect(asked).toContain(STUDENT);
    expect(asked).not.toContain(CONSULTANT);
  });
});

// 기대하는 서비스는 허용 목록의 service 가 아니라 경로 앞부분에서 정한다. 목록의 값이 틀리면 여기서 걸린다.
const SERVICE_BY_PREFIX: Record<string, string> = {
  performance: "수행평가",
  inquiry: "심화탐구",
  selfeval: "자기평가",
};
const prefixOf = (path: string) => path.split("/")[2] ?? "";
const PREFIXED = PREMIUM_ENTRY_ROUTES.filter((r) =>
  Object.hasOwn(SERVICE_BY_PREFIX, prefixOf(r.path)),
);

describe("세션의 서비스", () => {
  // check-service-access 는 경로가 아니라 본문의 service_key 가 서비스를 정하므로 아래 표에서 뺀다.
  test("경로 앞부분으로 서비스를 모르는 라우트는 check-service-access 뿐이다", () => {
    expect(
      PREMIUM_ENTRY_ROUTES.filter((r) => !PREFIXED.includes(r)).map(
        (r) => r.path,
      ),
    ).toEqual(["/api/check-service-access"]);
  });

  test.each(
    PREFIXED.flatMap(({ method, path }) =>
      Object.values(SERVICE_BY_PREFIX)
        .filter((service) => service !== SERVICE_BY_PREFIX[prefixOf(path)])
        .map((service) => [method, path, service] as const),
    ),
  )("%s %s 는 %s 로 연 세션이 부를 수 없다", async (method, path, service) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const db = setDb(service);

    const res = await enter(app, path, { method });

    expect(res.body).toMatchObject({
      status: 403,
      code: PROBLEM_CODE.PREMIUM_ENTRY_ENDED,
    });
    expect(db.queries).toEqual([]);
    expect(db.rpcCalls).toHaveLength(1);
  });

  test.each([
    ["GET", "/api/inquiry/reports", undefined],
    ["GET", "/api/selfeval/reports", undefined],
    ["POST", "/api/check-service-access", { service_key: "inquiry" }],
    ["POST", "/api/check-service-access", { service_key: "goal" }],
    ["POST", "/api/check-service-access", { service_key: "__proto__" }],
    ["POST", "/api/check-service-access", {}],
  ])(
    "수행평가로 연 세션은 %s %s %j 를 부를 수 없다",
    async (method, path, body) => {
      const db = setDb("수행평가");

      const res = await enter(app, path, { method, body });

      expect(res.body).toMatchObject({
        status: 403,
        code: PROBLEM_CODE.PREMIUM_ENTRY_ENDED,
      });
      expect(db.queries).toEqual([]);
      expect(db.rpcCalls).toHaveLength(1);
    },
  );
});

describe("확인하지 못한 진입", () => {
  test("확인 쿼리가 실패하면 진입이 끝났다고 답하지 않고 500 으로 거절한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = setDb(
      "수행평가",
      {},
      {
        fn_premium_entry_student: () => ({
          data: null,
          error: { message: "끊김" },
        }),
      },
    );

    const res = await enter(app, "/api/performance/reports");

    expect(res.body).toMatchObject({
      status: 500,
      code: PROBLEM_CODE.INTERNAL_ERROR,
    });
    expect(db.queries).toEqual([]);
  });
});

describe("진입 중의 요청 로그", () => {
  async function logged(service: string | null) {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    setDb(service, {
      performance_sessions: () => ({ data: [], error: null }),
    });
    await enter(app, "/api/performance/reports");
    const line = String(log.mock.calls.at(-1)?.[0]);
    return { line, fields: JSON.parse(line) as Record<string, unknown> };
  }

  test("userId 는 컨설턴트이고 학생은 다른 칸이며 세션 번호와 토큰은 없다", async () => {
    const { line, fields } = await logged("수행평가");

    expect(fields).toMatchObject({ userId: CONSULTANT, studentId: STUDENT });
    expect(line).not.toContain(SESSION);
    expect(line).not.toContain("consultant-token");
  });

  test("거절한 요청에도 누른 컨설턴트를 적는다", async () => {
    const { fields } = await logged(null);

    expect(fields).toMatchObject({ userId: CONSULTANT, status: 403 });
    expect(fields).not.toHaveProperty("studentId");
  });
});
