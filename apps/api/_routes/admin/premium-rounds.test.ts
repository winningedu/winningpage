// /api/admin/premium-designations/students/:id 의 자료 요약, 회차 만들기, 옵션 등록과 해제.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  firstQuery,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const STUDENT_ID = "11111111-1111-4111-8111-111111111111";

let tables: Record<string, Respond> = {};
let fake: ReturnType<typeof createAdminFake>;

function setup(level: string | null = "edit") {
  fake = createAdminFake({
    permissions: level ? [{ resource_key: "premiumDesignations", level }] : [],
    tables,
  });
  kit.admin = fake;
}

const rows =
  (data: unknown): Respond =>
  () => ({ data, error: null });

beforeEach(() => {
  tables = {
    premium_designations: rows({ tenant: { school_year: 2031 } }),
    premium_rounds: rows([]),
  };
});

const call = (
  path: string,
  request: Parameters<typeof callRoute>[1] = {},
  studentId = STUDENT_ID,
) =>
  callRoute(
    {
      app,
      path: `/api/admin/premium-designations/students/${studentId}${path}`,
    },
    request,
  );

const emptyRound = (round: number) => ({
  round,
  roundId: null,
  status: null,
  materialCount: 0,
  lastUploadedAt: null,
});

const emptyItems = () => [
  { item: "내신결과 상담", rounds: [1, 2, 3, 4].map(emptyRound) },
  { item: "연간 성장결과", rounds: [emptyRound(1)] },
  { item: "수시카드 리포트", rounds: [emptyRound(1)] },
  { item: "수시면접", rounds: [emptyRound(1)] },
  { item: "자기소개서", rounds: [emptyRound(1)] },
  { item: "미술활동보고서", rounds: [emptyRound(1)] },
];

describe("GET /summary 학생의 항목별 자료 요약", () => {
  test("학생 하나와 학년도로 걸러 읽고 숨긴 자료를 뺀 수를 DB 에서 센다", async () => {
    tables.premium_rounds = rows([
      {
        id: "r2",
        item: "내신결과 상담",
        round: 2,
        status: "등록",
        materials: [{ count: 3 }],
        latest: [{ created_at: "2031-07-01T09:00:00+00:00" }],
      },
    ]);
    setup("view");

    const res = await call("/summary");

    expect(res.status).toBe(200);
    const items = emptyItems();
    items[0]?.rounds.splice(1, 1, {
      round: 2,
      roundId: "r2",
      status: "등록",
      materialCount: 3,
      lastUploadedAt: "2031-07-01T09:00:00.000Z",
    } as never);
    expect(res.body).toEqual({ schoolYear: 2031, items });

    const query = firstQuery(fake, "premium_rounds");
    expect(argsOf(query, "select")?.[0]).toContain(
      "materials:premium_materials(count)",
    );
    expect(callsOf(query, "eq").map((c) => c.args)).toEqual([
      ["student_id", STUDENT_ID],
      ["school_year", 2031],
    ]);
    expect(callsOf(query, "is").map((c) => c.args)).toEqual([
      ["materials.hidden_at", null],
      ["latest.hidden_at", null],
    ]);
    expect(argsOf(query, "limit")).toEqual([1, { referencedTable: "latest" }]);
  });

  test("학년도를 주면 그 숫자를 그대로 쓴다", async () => {
    setup("view");
    const res = await call("/summary", { query: { schoolYear: "2029" } });
    expect(res.body).toEqual({ schoolYear: 2029, items: emptyItems() });
  });

  test("지정 기록이 없는 학생은 404", async () => {
    tables.premium_designations = rows(null);
    setup("view");
    const res = await call("/summary");
    expect(res.status).toBe(404);
    expect(fake.queries.map((q) => q.table)).not.toContain("premium_rounds");
  });

  test("메뉴 권한이 없는 직원은 403", async () => {
    setup(null);
    const res = await call("/summary");
    expect(res.status).toBe(403);
  });
});
