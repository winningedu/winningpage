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
});
