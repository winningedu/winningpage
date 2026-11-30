// GET /api/console/enrollment/summary 의 읽기 순서: 서로 기다릴 필요 없는 읽기는 함께 시작한다.
// 기관 정보를 기다리는 동안 학급, 담임 읽기가 시작되고, 가입 전 명단, 서비스 이용, 목표 현황은 함께 시작한다.
// 읽기마다 테스트가 푸는 deferred 를 쥐고 있어, 시작한 시점을 보고 나서 풀어 응답이 그대로인지 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  schoolAdminActor,
} from "../../../_lib/console/consoleTestKit.js";

function deferred() {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

const gate = vi.hoisted(() => ({
  state: null as unknown as KitState,
  tables: [] as string[],
  helpers: [] as string[],
  tenant: null as Promise<void> | null,
  pending: null as Promise<void> | null,
}));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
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

vi.mock("../../../_lib/console/directory.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../_lib/console/directory.js")>();
  return {
    ...actual,
    loadTenant: async (...args: Parameters<typeof actual.loadTenant>) => {
      await gate.tenant;
      return actual.loadTenant(...args);
    },
  };
});

vi.mock("../../../_lib/console/rosterPending.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../../_lib/console/rosterPending.js")
    >();
  return {
    ...actual,
    loadPendingStudents: async (
      ...args: Parameters<typeof actual.loadPendingStudents>
    ) => {
      gate.helpers.push("pending");
      await gate.pending;
      return actual.loadPendingStudents(...args);
    },
  };
});

vi.mock("../../../_lib/console/serviceUsage.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../../_lib/console/serviceUsage.js")
    >();
  return {
    ...actual,
    loadServiceUsage: (...args: Parameters<typeof actual.loadServiceUsage>) => {
      gate.helpers.push("usage");
      return actual.loadServiceUsage(...args);
    },
  };
});

vi.mock("../../../_lib/console/goalStatus.js", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../../_lib/console/goalStatus.js")
    >();
  return {
    ...actual,
    loadGoalStatus: (...args: Parameters<typeof actual.loadGoalStatus>) => {
      gate.helpers.push("goal");
      return actual.loadGoalStatus(...args);
    },
  };
});

import { app } from "../../app.js";

const get = () =>
  callRoute(
    { app, path: "/api/console/enrollment/summary" },
    { method: "GET", headers: { "X-Time-Zone": "Asia/Seoul" } },
  );

beforeEach(() => {
  gate.state = createKitState();
  gate.state.actor = schoolAdminActor();
  gate.state.rows.tenants = () => ({
    school_year: 2026,
    time_zone: "Asia/Seoul",
    org_type: "학교",
    is_catch_all: false,
  });
  for (const table of [
    "student_enrollments",
    "classes",
    "class_groups",
    "teacher_class_assignments",
    "teachers",
    "roster_pending_students",
  ]) {
    gate.state.rows[table] = () => [];
  }
  gate.tables = [];
  gate.helpers = [];
  gate.tenant = null;
  gate.pending = null;
});

describe("GET /api/console/enrollment/summary read order", () => {
  test("classes, assignments and teachers start while the tenant read is still pending, and the answer is unchanged", async () => {
    const tenant = deferred();
    gate.tenant = tenant.promise;

    const response = get();

    await vi.waitFor(() => {
      expect(gate.tables).toEqual(
        expect.arrayContaining([
          "classes",
          "teacher_class_assignments",
          "teachers",
        ]),
      );
    });
    tenant.release();
    expect(await response).toMatchObject({
      status: 200,
      body: { orgType: "학교", classes: [] },
    });
  });

  test("the pending roster, service usage and goal status reads start together", async () => {
    const pending = deferred();
    gate.pending = pending.promise;

    const response = get();

    await vi.waitFor(() => {
      expect(gate.helpers).toEqual(
        expect.arrayContaining(["pending", "usage", "goal"]),
      );
    });
    pending.release();
    expect(await response).toMatchObject({ status: 200 });
  });
});
