// /api/admin/premium-designations 계약 검증. 쓰기는 DB 함수가 하므로 인자와 오류 매핑을 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  firstQuery,
  problemCode,
  queriesOn,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const route = (path: string) => ({
  app,
  path: `/api/admin/premium-designations${path}`,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let fake: ReturnType<typeof createAdminFake>;

function setup(level: string | null = "edit", key = "premiumDesignations") {
  fake = createAdminFake({
    permissions: level ? [{ resource_key: key, level }] : [],
    tables,
    rpcs,
  });
  kit.admin = fake;
}

const rows =
  (data: unknown, count?: number): Respond =>
  () => ({ data, error: null, count: count ?? null });

beforeEach(() => {
  tables = {};
  rpcs = {};
});

const STUDENT_ID = "11111111-1111-4111-8111-111111111111";

const listRow = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  student_id: STUDENT_ID,
  tenant_id: "premium",
  start_date: "2026-03-01",
  end_date: "2026-12-31",
  time_zone: "Asia/Tokyo",
  released_at: null,
  version: 2,
  prev_tenant_id: null,
  student: { name: "김학생", tenant_id: "premium" },
  tenant: { name: "프리미엄" },
  ...over,
});

const item = (over: Record<string, unknown> = {}) => ({
  id: "d1",
  studentId: STUDENT_ID,
  studentName: "김학생",
  tenantName: "프리미엄",
  startDate: "2026-03-01",
  endDate: "2026-12-31",
  timeZone: "Asia/Tokyo",
  releasedAt: null,
  version: 2,
  needsCleanup: false,
  restoreReason: null,
  classNeeded: false,
  ...over,
});

describe("GET / 지정 목록", () => {
  test("메뉴 권한이 없는 직원은 403 (ADM-015)", async () => {
    setup("edit", "members");
    const res = await callRoute(route(""));
    expect(res.status).toBe(403);
    expect(fake.queries.map((q) => q.table)).not.toContain(
      "premium_designations",
    );
  });

  test("DB 에서 탈퇴 계정을 빼고 20행씩 읽는다", async () => {
    tables = { premium_designations: rows([listRow()], 41) };
    setup("view");
    const res = await callRoute(route(""), { query: { page: "2" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [item()], total: 41 });
    const query = firstQuery(fake, "premium_designations");
    expect(argsOf(query, "range")).toEqual([20, 39]);
    expect(argsOf(query, "or")).toEqual([
      "is_active.is.null,is_active.eq.true",
      { referencedTable: "student" },
    ]);
    expect(callsOf(query, "order").map((c) => c.args)).toEqual([
      ["released_at", { ascending: false, nullsFirst: true }],
      ["created_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
  });

  // 해제 기록 하나를 목록과 이력 조회가 함께 돌려주는 상황.
  const released = (studentTenant: string, prevTenant: string) => {
    const row = listRow({
      released_at: "2026-12-01T00:00:00+00:00",
      prev_tenant_id: prevTenant,
      student: { name: "김학생", tenant_id: studentTenant },
    });
    return rows([row], 1);
  };
  const releasedItem = {
    releasedAt: "2026-12-01T00:00:00.000Z",
  };

  test("해제됐는데 소속이 아직 프리미엄 기관이면 소속 정리 필요와 이유", async () => {
    tables = {
      premium_designations: released("premium", "old"),
      admin_access_logs: rows([
        { meta: { designation_id: "d1", after: { restore_error: "WC100" } } },
      ]),
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({
      items: [
        item({
          ...releasedItem,
          needsCleanup: true,
          restoreReason:
            "이전 기관에 올해 졸업 기록이 남아 있어 되돌리지 못했습니다.",
        }),
      ],
      total: 1,
    });
  });

  test("직전 소속으로 돌아갔는데 올해 반이 없으면 반 배정 필요", async () => {
    tables = {
      premium_designations: released("old", "old"),
      admin_access_logs: rows([]),
      student_enrollments: rows([
        {
          student_id: STUDENT_ID,
          tenant_id: "old",
          school_year: 2025,
          tenant: { school_year: 2026 },
        },
      ]),
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({
      items: [item({ ...releasedItem, classNeeded: true })],
      total: 1,
    });
  });

  test("올해 반이 있으면 반 배정 필요가 아니다", async () => {
    tables = {
      premium_designations: released("old", "old"),
      admin_access_logs: rows([]),
      student_enrollments: rows([
        {
          student_id: STUDENT_ID,
          tenant_id: "old",
          school_year: 2026,
          tenant: { school_year: 2026 },
        },
      ]),
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({ items: [item(releasedItem)], total: 1 });
  });

  test("다시 지정한 학생의 지난 기록에는 표시가 없다", async () => {
    let reads = 0;
    const list = released("premium", "old");
    tables = {
      premium_designations: (query) => {
        reads += 1;
        return reads === 1
          ? list(query)
          : {
              data: [
                { id: "d2", student_id: STUDENT_ID, released_at: null },
                {
                  id: "d1",
                  student_id: STUDENT_ID,
                  released_at: "2026-12-01T00:00:00+00:00",
                },
              ],
              error: null,
            };
      },
    };
    setup("view");
    const res = await callRoute(route(""));
    expect(res.body).toEqual({ items: [item(releasedItem)], total: 1 });
    expect(queriesOn(fake, "premium_designations")).toHaveLength(2);
  });
});
