// GET /api/console/enrollment-requests 의 읽기 순서: 학급 읽기는 신청 목록 읽기를 기다리지 않고 함께 시작한다.
// 신청 목록 읽기를 테스트가 푸는 deferred 로 쥐고 있어, 학급 읽기가 시작된 뒤에 풀어 응답이 그대로인지 본다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  schoolAdminActor,
} from "#api/_lib/console/consoleTestKit.js";

const gate = vi.hoisted(() => ({
  state: null as unknown as KitState,
  tables: [] as string[],
  changes: null as Promise<void> | null,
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
    readAll: async (...args: Parameters<typeof actual.readAll>) => {
      if (args[1] === "enrollment_changes") await gate.changes;
      return actual.readAll(...args);
    },
  };
});

import { app } from "#api/_routes/app.js";

// 이름 가림은 사이트가 정한다.
afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
  gate.state = createKitState();
  gate.state.actor = schoolAdminActor();
  gate.state.rows.enrollment_changes = () => [];
  gate.state.rows.classes = () => [];
  gate.state.rows.class_groups = () => [];
  gate.tables = [];
  gate.changes = null;
});

describe("GET /api/console/enrollment-requests read order", () => {
  test("the class index read starts while the request list read is still pending, and the answer is unchanged", async () => {
    let release: () => void = () => {};
    gate.changes = new Promise<void>((resolve) => {
      release = resolve;
    });

    const response = callRoute(
      { app, path: "/api/console/enrollment-requests" },
      { method: "GET" },
    );

    await vi.waitFor(() => {
      expect(gate.tables).toContain("classes");
    });
    expect(gate.tables).not.toContain("enrollment_changes");
    release();
    expect(await response).toMatchObject({
      status: 200,
      body: { total: 0, page: 1, pageCount: 0, items: [] },
    });
  });
});
