// GET /api/enrollment/me 의 읽기 순서: 학급 목록은 기관 id 만 있으면 읽혀 기관 읽기와 함께 시작한다.
// 기관 읽기를 쥐고 있는 deferred 를 푸는 동안 학급 읽기가 이미 시작됐는지 보고, 응답이 그대로인지 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
} from "#api/_lib/console/consoleTestKit.js";

const gate = vi.hoisted(() => ({
  state: null as unknown as KitState,
  tables: [] as string[],
  release: () => {},
  tenant: null as Promise<void> | null,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => {
    const admin = createFakeAdmin(gate.state);
    return {
      ...admin,
      from: (table: string) => {
        gate.tables.push(table);
        return admin.from(table);
      },
    };
  },
}));

vi.mock("#api/_lib/console/directory.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("#api/_lib/console/directory.js")>();
  return {
    ...actual,
    loadTenant: async (...args: Parameters<typeof actual.loadTenant>) => {
      await gate.tenant;
      return actual.loadTenant(...args);
    },
  };
});

import { app } from "#api/_routes/app.js";

beforeEach(() => {
  gate.state = createKitState();
  gate.state.user = { id: "student-1", email: "s@example.com" };
  gate.state.rows.profiles = () => ({ tenant_id: "tenant-1" });
  gate.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  gate.state.rows.classes = () => [];
  gate.state.rows.class_groups = () => [];
  gate.state.rows.student_enrollments = () => null;
  gate.state.rows.enrollment_changes = () => null;
  gate.tables = [];
  gate.tenant = new Promise<void>((resolve) => {
    gate.release = resolve;
  });
});

describe("GET /api/enrollment/me read order", () => {
  test("the class list read starts while the tenant read is still pending, and the answer is unchanged", async () => {
    const response = callRoute(
      { app, path: "/api/enrollment/me" },
      { method: "GET" },
    );

    await vi.waitFor(() => {
      expect(gate.tables).toContain("classes");
    });
    expect(gate.tables).not.toContain("student_enrollments");
    gate.release();
    expect(await response).toMatchObject({
      status: 200,
      body: { orgType: "학교", enrollment: null, pending: null },
    });
  });
});
