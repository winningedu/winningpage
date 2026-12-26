// GET /api/console/students/overview 계약 검증. 범위 안 학생의 종합현황표만 열고 열람을 로그에 남긴다.

import { overviewSheetSchema } from "@winning/shared/premium/overview.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const S1 = "00000000-0000-4000-8000-000000000001";
const S2 = "00000000-0000-4000-8000-000000000002";

const route = { app, path: "/api/console/students/overview" };
const get = (studentId: string) =>
  callRoute(route, { method: "GET", query: { studentId } });

let productKind: string;

beforeEach(() => {
  productKind = "프리미엄";
  kit.state = createKitState();
  kit.state.actor = {
    kind: "homeroom",
    tenant_id: "tenant-1",
    teacher_id: "t1",
    class_ids: ["c-A"],
    proxy_session_id: null,
    must_change_password: false,
  };
  const tables: Record<string, Record<string, unknown>[]> = {
    student_enrollments: [S1, S2].map((id) => ({
      student_id: id,
      tenant_id: "tenant-1",
      school_year: 2026,
      status: "active",
      grade: "고2",
      class_id: id === S1 ? "c-A" : "c-B",
    })),
    profiles: [{ id: S1, name: "김서연", username: "seo01" }],
    student_extra_classes: [],
    premium_designations: [],
    diagnosis_attempts: [],
    diagnosis_reports: [],
    goal_students: [],
    growth_profiles: [],
    growth_reports: [],
    performance_sessions: [],
    selfeval_sessions: [],
    inquiry_sessions: [],
    premium_rounds: [],
  };
  for (const [table, rows] of Object.entries(tables)) {
    kit.state.rows[table] = (filters) => matchRows(rows, filters);
  }
  kit.state.rows.tenants = () => ({
    school_year: 2026,
    product_kind: productKind,
  });
});

const audits = () =>
  kit.state.inserts.filter((i) => i.table === "admin_access_logs");

describe("GET /api/console/students/overview", () => {
  test("담당 학생의 종합현황표를 주고 열람을 로그에 남긴다", async () => {
    const r = await get(S1);

    expect(r.status).toBe(200);
    expect(overviewSheetSchema.parse(r.body)).toMatchObject({
      student: { name: "김서연", loginId: "seo01", grade: "고2" },
      progress: { doneCount: 0 },
    });
    expect(audits().map((a) => a.row)).toMatchObject([
      { action: "view", resource_key: "premiumOverview", target_id: S1 },
    ]);
  });

  test("담당 밖 학생은 404 이고 로그를 남기지 않는다", async () => {
    expect((await get(S2)).status).toBe(404);
    expect(audits()).toEqual([]);
  });

  test("guid 가 아닌 studentId 는 400 이고 로그를 남기지 않는다", async () => {
    expect((await get("abc")).status).toBe(400);
    expect(audits()).toEqual([]);
  });

  test("프리미엄 기관이 아니면 404 다", async () => {
    productKind = "위닝";

    expect((await get(S1)).status).toBe(404);
  });

  test("자료함 요약을 읽지 못하면 빠뜨리지 않고 500 이다", async () => {
    kit.state.selectErrors.premium_rounds = { message: "read failed" };

    expect((await get(S1)).status).toBe(500);
  });

  test("열람 로그를 남기지 못하면 500 이고 내용을 주지 않는다", async () => {
    kit.state.insertError = { message: "insert failed" };

    const r = await get(S1);

    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("김서연");
  });
});
