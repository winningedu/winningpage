// POST /api/console/students/extra-classes 계약 검증(QA 65, 학생의 추가 반 더하기). 학교 관리자와 본사 대행만.
// 멱등은 자원 키다: (학생, 학년도, 반) 한 줄이 키라서 같은 요청을 다시 보내면 200 { changed: false } 이고 접근 로그는 첫 번째만 남는다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { extraClassResponseSchema } from "../../../../shared/console/students/extra-classes.js";
import { callRoute } from "../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  schoolAdminActor,
} from "../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "../../app.js";

const route = { app, path: "/api/console/students/extra-classes" };
const post = (body: unknown) => callRoute(route, { method: "POST", body });

const STUDENT = "11111111-1111-4111-8111-111111111111";
const CLASS = "22222222-2222-4222-8222-222222222222";
const BODY = { studentId: STUDENT, classId: CLASS };

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rpc.fn_extra_class_add = () => ({ data: true, error: null });
});

const audits = () =>
  kit.state.inserts.filter((i) => i.table === "admin_access_logs");

describe("POST /api/console/students/extra-classes", () => {
  test("admin adds an extra class: rpc gets student, class, actor and tenant, response is { changed: true } and one audit row is written", async () => {
    const spy = vi.fn(() => ({ data: true, error: null }));
    kit.state.rpc.fn_extra_class_add = spy;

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
        meta: { studentId: STUDENT, classId: CLASS, op: "add" },
      }),
    ]);
  });

  test("a replay returns { changed: false } with 200 and writes no second audit row", async () => {
    const answers = [true, false];
    kit.state.rpc.fn_extra_class_add = () => ({
      data: answers.shift(),
      error: null,
    });

    const first = await post(BODY);
    const second = await post(BODY);

    expect(first).toMatchObject({ status: 200, body: { changed: true } });
    expect(second).toMatchObject({ status: 200, body: { changed: false } });
    expect(audits()).toHaveLength(1);
  });

  test("an HQ proxy session with write access may add", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "hq_proxy",
      proxy_session_id: "proxy-1",
    });

    expect((await post(BODY)).status).toBe(200);
  });

  test("a homeroom teacher is refused (403) and the rpc is not called", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: [CLASS],
    });

    expect((await post(BODY)).status).toBe(403);
    expect(kit.state.events).not.toContain("rpc:fn_extra_class_add");
  });

  test("a read-only HQ proxy session is refused (403 READ_ONLY_PROXY) and the rpc is not called", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "hq_proxy",
      proxy_session_id: "proxy-1",
    });
    kit.state.rows.proxy_sessions = () => ({ reason: "read_only" });

    expect(await post(BODY)).toMatchObject({
      status: 403,
      body: { code: "READ_ONLY_PROXY" },
    });
    expect(kit.state.events).not.toContain("rpc:fn_extra_class_add");
  });

  test("rejects a missing or non-uuid studentId or classId with 400", async () => {
    for (const body of [
      {},
      { studentId: STUDENT },
      { classId: CLASS },
      { studentId: "s1", classId: CLASS },
      { studentId: STUDENT, classId: 3 },
      null,
    ]) {
      expect(await post(body)).toMatchObject({
        status: 400,
        body: { code: "VALIDATION_FAILED" },
      });
    }
    expect(kit.state.events).not.toContain("rpc:fn_extra_class_add");
  });

  test.each([
    ["WC115", 409, "EXTRA_CLASS_NEEDS_PRIMARY"],
    ["WC116", 400, "EXTRA_CLASS_IS_PRIMARY"],
    ["WC117", 400, "EXTRA_CLASS_GRADE_MISMATCH"],
    ["WC081", 404, "NOT_FOUND"],
    ["23503", 400, "INVALID_CLASS"],
  ])(
    "rpc error %s becomes %i %s and nothing is audited",
    async (sqlState, status, code) => {
      kit.state.rpc.fn_extra_class_add = () => ({
        data: null,
        error: { code: sqlState, message: "x" },
      });

      expect(await post(BODY)).toMatchObject({ status, body: { code } });
      expect(audits()).toEqual([]);
    },
  );

  test("an unknown rpc error is 500 and nothing is audited", async () => {
    kit.state.rpc.fn_extra_class_add = () => ({
      data: null,
      error: { message: "down" },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect((await post(BODY)).status).toBe(500);
    expect(audits()).toEqual([]);
  });
});
