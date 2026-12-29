// GET /api/premium/overview: 학생 본인과 계약 학부모만 연다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
} from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeDb,
  createFakeSupabase,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({
  userId: "",
  db: null as unknown,
  build: vi.fn(),
}));

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({
    userId: state.userId,
    user: { id: state.userId },
    token: "t",
  }),
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));
// 내용은 overviewSheet.test.ts 가 본다. 여기서는 누가 어떤 viewer 로 여는지만 본다.
vi.mock("#api/_lib/premium/overviewSheet.js", () => ({
  buildOverviewSheet: state.build,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { premium } from "#api/_routes/premium/app.js";

const app = createRootApp().route("/api/premium", premium);

const STUDENT_1 = "00000000-0000-4000-8000-000000000001";
const STUDENT_2 = "00000000-0000-4000-8000-000000000002";

const student = (id: string, tenantId: string | null) => ({
  id,
  member_type: "student",
  tenant_id: tenantId,
});
const parent = (id: string) => ({
  id,
  member_type: "parent",
  tenant_id: null,
});
const designation = (studentId: string, parentId: string) => ({
  student_id: studentId,
  contract_parent_id: parentId,
  tenant_id: "premium-1",
  start_date: "2026-01-02",
  time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
  released_at: null,
});

beforeEach(() => {
  state.build.mockReset().mockResolvedValue({ dday: null });
  state.db = createFakeSupabase(
    createFakeDb({
      tables: {
        profiles: [
          student(STUDENT_1, "premium-1"),
          student(STUDENT_2, "premium-1"),
          parent("parent-1"),
          parent("parent-2"),
        ],
        premium_designations: [
          designation(STUDENT_1, "parent-1"),
          designation(STUDENT_2, "parent-2"),
        ],
        parent_child_links: ["parent-1", "parent-2"].map((id) => ({
          parent_id: id,
          student_id: STUDENT_1,
          status: "approved",
        })),
      },
      rpcs: { fn_premium_in_period: () => true },
    }),
  );
});

async function get(userId: string, query = "") {
  state.userId = userId;
  const res = await app.request(`/api/premium/overview${query}`);
  return { status: res.status, body: await res.json() };
}

const built = () => state.build.mock.calls[0]?.[1];

describe("GET /api/premium/overview", () => {
  test("학생은 본인 것을 student 로 연다", async () => {
    expect((await get(STUDENT_1)).status).toBe(200);
    expect(built()).toEqual({
      studentId: STUDENT_1,
      tenantId: "premium-1",
      viewer: { kind: "student" },
    });
  });

  test("요청의 시간대를 코칭 계산에 넘긴다", async () => {
    state.userId = STUDENT_1;
    await app.request("/api/premium/overview", {
      headers: { "x-time-zone": "Europe/Paris" }, // tz-literal-ok: 요청 헤더의 시간대 값
    });

    expect(built()).toMatchObject({
      viewerZone: "Europe/Paris", // tz-literal-ok: 요청 헤더의 시간대 값
    });
  });

  test("계약 학부모는 자녀 것을 parent 로 연다", async () => {
    const r = await get("parent-1", `?studentId=${STUDENT_1}`);

    expect(r.status).toBe(200);
    expect(built()).toEqual({
      studentId: STUDENT_1,
      tenantId: "premium-1",
      viewer: { kind: "parent", parentId: "parent-1" },
    });
  });

  // parent-1 은 두 학생의 계약 학부모라 premiumMember 는 student-1 로 통과하고, 거절은 student-2 검사에서 난다.
  const contractsBoth = ({
    linkOfSecond,
    secondInPeriod,
  }: {
    linkOfSecond: "approved" | "pending";
    secondInPeriod: boolean;
  }) => {
    state.db = createFakeSupabase(
      createFakeDb({
        tables: {
          profiles: [
            student(STUDENT_1, "premium-1"),
            student(STUDENT_2, "premium-1"),
            parent("parent-1"),
          ],
          premium_designations: [
            designation(STUDENT_1, "parent-1"),
            designation(STUDENT_2, "parent-1"),
          ],
          parent_child_links: [
            {
              parent_id: "parent-1",
              student_id: STUDENT_1,
              status: "approved",
            },
            {
              parent_id: "parent-1",
              student_id: STUDENT_2,
              status: linkOfSecond,
            },
          ],
        },
        rpcs: {
          fn_premium_in_period: (args) =>
            args.p_student === STUDENT_1 || secondInPeriod,
          fn_local_date: () => "2026-09-17",
        },
      }),
    );
  };

  test.each([
    ["이 학생과는 연결이 승인되지 않은", "pending", true],
    ["이 학생의 이용 기간은 끝난", "approved", false],
  ] as const)(
    "다른 자녀가 있어도 %s 계약 학부모는 403 이다",
    async (_, linkOfSecond, secondInPeriod) => {
      contractsBoth({ linkOfSecond, secondInPeriod });

      const other = await get("parent-1", `?studentId=${STUDENT_1}`);
      state.build.mockClear();
      const r = await get("parent-1", `?studentId=${STUDENT_2}`);

      expect(other.status).toBe(200);
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ detail: "볼 수 없는 학생이에요." });
      expect(state.build).not.toHaveBeenCalled();
    },
  );

  test("열람 동의가 없는 계약 학부모도 200 이고 자료함 칸만 없다", async () => {
    const { buildOverviewSheet } = await vi.importActual<
      typeof import("#api/_lib/premium/overviewSheet.js")
    >("#api/_lib/premium/overviewSheet.js");
    const kit = createKitState();
    kit.rows.tenants = () => ({ school_year: 2026 });
    for (const table of [
      "profiles",
      "student_enrollments",
      "premium_designations",
    ]) {
      kit.rows[table] = () => [];
    }
    kit.rpc.fn_premium_parent_can_view = () => ({ data: false, error: null });
    state.build.mockImplementation((_db, input) =>
      buildOverviewSheet(createFakeAdmin(kit) as never, input),
    );

    const r = await get("parent-1", `?studentId=${STUDENT_1}`);

    expect(r.status).toBe(200);
    expect(Object.keys(r.body as object)).toEqual(["student", "dday"]);
  });

  test("guid 가 아닌 studentId 는 400 이다", async () => {
    const r = await get(STUDENT_1, "?studentId=abc");

    expect(r.status).toBe(400);
    expect(state.build).not.toHaveBeenCalled();
  });

  test.each([
    ["다른 학생의 id 를 낸 학생", STUDENT_1, `?studentId=${STUDENT_2}`],
    ["계약 학부모가 아닌 연결 학부모", "parent-2", `?studentId=${STUDENT_1}`],
    ["연결이 없는 학부모", "parent-1", `?studentId=${STUDENT_2}`],
    ["학생을 고르지 않은 학부모", "parent-1", ""],
  ])("%s 는 403 이다", async (_, userId, query) => {
    expect((await get(userId, query)).status).toBe(403);
    expect(state.build).not.toHaveBeenCalled();
  });
});
