// POST /api/console/memos/hide 계약 검증(W9d 메모 삭제). 작성자만 화면에서 숨기고 작성자와 시각은 남는다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoHideResponseSchema } from "../../../../shared/console/memos/hide.js";
import { callRoute } from "../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "../../app.js";

const route = { app, path: "/api/console/memos/hide" };
const post = (body: unknown) => callRoute(route, { method: "POST", body });

const row = (over: Record<string, unknown>) => ({
  id: "m1",
  tenant_id: "tenant-1",
  student_id: "s1",
  author_teacher_id: "t-home",
  proxy_session_id: null,
  hidden_at: null,
  ...over,
});

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor({
    kind: "homeroom",
    class_ids: ["c-A"],
    teacher_id: "t-home",
  });
  kit.state.rows.teacher_memos = (f) =>
    matchRows(
      [
        row({}),
        row({ id: "m2", author_teacher_id: "t-admin" }),
        row({ id: "m3", hidden_at: "2026-10-30T00:00:00Z" }),
        row({ id: "m9", tenant_id: "tenant-2" }),
        row({ id: "m5", author_teacher_id: null, proxy_session_id: "ps1" }),
      ],
      f,
    );
});

describe("POST /api/console/memos/hide", () => {
  test("the author hides the memo: hidden_at is set, nothing is deleted, one audit record", async () => {
    const r = await post({ memoId: "m1" });

    expect(r.status).toBe(200);
    expect(memoHideResponseSchema.parse(r.body)).toEqual({});
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(kit.state.updates).toHaveLength(1);
    expect(kit.state.updates[0]).toMatchObject({
      table: "teacher_memos",
      filters: { id: "m1", author_teacher_id: "t-home" },
    });
    expect(kit.state.updates[0]?.values.hidden_at).toEqual(expect.any(String));
    expect(
      kit.state.inserts.filter((i) => i.table === "admin_access_logs")[0]?.row,
    ).toMatchObject({
      action: "update",
      resource_key: "teacherMemo",
      target_id: "m1",
    });
  });

  test("another teacher's memo is 403 and stays as it is", async () => {
    const r = await post({ memoId: "m2" });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "FORBIDDEN",
      detail: "작성한 선생님만 지울 수 있어요.",
    });
    expect(kit.state.updates).toEqual([]);
    expect(kit.state.inserts).toEqual([]);
  });

  test("an unknown memo and a memo of another tenant are 404", async () => {
    const unknown = await post({ memoId: "nope" });
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({
      code: "NOT_FOUND",
      detail: "메모를 찾을 수 없습니다.",
    });
    expect((await post({ memoId: "m9" })).status).toBe(404);
    expect(kit.state.updates).toEqual([]);
  });

  test("hiding a memo that is already hidden is a no-op success", async () => {
    const r = await post({ memoId: "m3" });
    expect(r.status).toBe(200);
    expect(kit.state.updates).toEqual([]);
    expect(kit.state.inserts).toEqual([]);
  });

  test("a bad body is 400", async () => {
    const r = await post({});
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("a proxy session hides a memo written in the same proxy session and nothing else", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "hq_proxy",
      teacher_id: null,
      proxy_session_id: "ps1",
    });

    expect((await post({ memoId: "m1" })).status).toBe(403);
    expect(kit.state.updates).toEqual([]);

    expect((await post({ memoId: "m5" })).status).toBe(200);
    expect(kit.state.updates[0]).toMatchObject({
      table: "teacher_memos",
      filters: { id: "m5", proxy_session_id: "ps1" },
    });
  });

  test("a teacher cannot hide a memo written by a proxy session, and another proxy session cannot either", async () => {
    expect((await post({ memoId: "m5" })).status).toBe(403);
    kit.state.actor = schoolAdminActor({
      kind: "hq_proxy",
      teacher_id: null,
      proxy_session_id: "ps2",
    });
    expect((await post({ memoId: "m5" })).status).toBe(403);
    expect(kit.state.updates).toEqual([]);
  });

  test("an actor with neither a teacher nor a proxy session is 403", async () => {
    kit.state.actor = schoolAdminActor({ teacher_id: null });
    const r = await post({ memoId: "m1" });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "FORBIDDEN",
      detail: "메모를 지울 수 없습니다.",
    });
  });

  test("GET is 405", async () => {
    expect((await callRoute(route, { method: "GET" })).status).toBe(405);
  });
});
