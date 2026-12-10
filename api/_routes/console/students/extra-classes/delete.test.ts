// POST /api/console/students/extra-classes/delete 계약 검증(QA 65, 학생의 추가 반 빼기). 학교 관리자와 본사 대행만.
// 이미 없는 줄을 빼는 요청은 200 { changed: false } 이고 접근 로그는 실제로 지웠을 때만 쓴다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { extraClassResponseSchema } from "../../../../../shared/console/students/extra-classes.js";
import { callRoute } from "../../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  schoolAdminActor,
} from "../../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "../../../app.js";

const route = { app, path: "/api/console/students/extra-classes/delete" };
const post = (body: unknown) => callRoute(route, { method: "POST", body });

const STUDENT = "11111111-1111-4111-8111-111111111111";
const CLASS = "22222222-2222-4222-8222-222222222222";
const BODY = { studentId: STUDENT, classId: CLASS };

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rpc.fn_extra_class_remove = () => ({ data: true, error: null });
});

const audits = () =>
  kit.state.inserts.filter((i) => i.table === "admin_access_logs");

describe("POST /api/console/students/extra-classes/delete", () => {
  test("admin removes an extra class: rpc gets student, class, actor and tenant, response is { changed: true } and one audit row is written", async () => {
    const spy = vi.fn(() => ({ data: true, error: null }));
    kit.state.rpc.fn_extra_class_remove = spy;

    const res = await post(BODY);

    expect(res).toMatchObject({ status: 200, body: { changed: true } });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(extraClassResponseSchema.parse(res.body)).toEqual({ changed: true });
    expect(spy).toHaveBeenCalledWith({
      p_student: STUDENT,
      p_class: CLASS,
      p_actor: kit.state.user?.id,
      p_tenant: "tenant-1",
    });
    expect(audits().map((a) => a.row)).toEqual([
      expect.objectContaining({
        action: "update",
        resource_key: "studentExtraClass",
        target_id: STUDENT,
        tenant_id: "tenant-1",
        meta: { studentId: STUDENT, classId: CLASS, op: "remove" },
      }),
    ]);
  });

  test("removing an absent row returns { changed: false } with 200 and writes no audit row", async () => {
    kit.state.rpc.fn_extra_class_remove = () => ({ data: false, error: null });

    expect(await post(BODY)).toMatchObject({
      status: 200,
      body: { changed: false },
    });
    expect(audits()).toEqual([]);
  });

  test("a homeroom teacher is refused (403) and the rpc is not called", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: [CLASS],
    });

    expect((await post(BODY)).status).toBe(403);
    expect(kit.state.events).not.toContain("rpc:fn_extra_class_remove");
  });

  test("a read-only HQ proxy session is refused (403 READ_ONLY_PROXY)", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "hq_proxy",
      proxy_session_id: "proxy-1",
    });
    kit.state.rows.proxy_sessions = () => ({ reason: "read_only" });

    expect(await post(BODY)).toMatchObject({
      status: 403,
      body: { code: "READ_ONLY_PROXY" },
    });
    expect(kit.state.events).not.toContain("rpc:fn_extra_class_remove");
  });

  test("rejects a missing or non-uuid body with 400", async () => {
    for (const body of [
      {},
      { studentId: STUDENT },
      { studentId: "s1", classId: CLASS },
      null,
    ]) {
      expect(await post(body)).toMatchObject({
        status: 400,
        body: { code: "VALIDATION_FAILED" },
      });
    }
    expect(kit.state.events).not.toContain("rpc:fn_extra_class_remove");
  });

  test("rpc error WC081 becomes 404 NOT_FOUND and nothing is audited", async () => {
    kit.state.rpc.fn_extra_class_remove = () => ({
      data: null,
      error: { code: "WC081", message: "x" },
    });

    expect(await post(BODY)).toMatchObject({
      status: 404,
      body: { code: "NOT_FOUND" },
    });
    expect(audits()).toEqual([]);
  });
});
