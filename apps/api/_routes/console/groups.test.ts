// POST /api/console/groups 계약 검증. 그룹 만들기는 학교 관리자만, 기관은 행위자에서 정한다.

import { createGroupResponseSchema } from "@winning/shared/console/groups.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  actor: {} as Record<string, unknown>,
  insertError: null as unknown,
  logError: null as unknown,
  inserts: [] as { table: string; row: Row }[],
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "user-1", email: "t@example.com" } },
        error: null,
      }),
    },
    rpc: () => Promise.resolve({ data: [state.actor], error: null }),
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () =>
          Promise.resolve({ data: { login_id: "SM123456" }, error: null }),
        insert: (row: Row) => {
          state.inserts.push({ table, row });
          const failure =
            table === "class_groups" ? state.insertError : state.logError;
          const tail = {
            select: () => ({
              single: () =>
                Promise.resolve({
                  data: failure ? null : { id: "group-1", name: row.name },
                  error: failure,
                }),
            }),
            // admin_access_logs 는 select 없이 바로 await 한다.
            // biome-ignore lint/suspicious/noThenProperty: postgrest 쿼리 빌더는 await 가능한 객체다.
            then: (resolve: (v: unknown) => unknown) =>
              resolve({ error: failure }),
          };
          return tail;
        },
      };
      return chain;
    },
  }),
}));

import { app } from "#api/_routes/app.js";

const post = (body: unknown) =>
  callRoute({ app, path: "/api/console/groups" }, { method: "POST", body });

const SCHOOL_ADMIN = {
  kind: "school_admin",
  tenant_id: "tenant-1",
  teacher_id: "teacher-9",
  class_ids: [],
  proxy_session_id: null,
  must_change_password: false,
};

const groupInsert = () =>
  state.inserts.find((i) => i.table === "class_groups")?.row;

beforeEach(() => {
  state.actor = SCHOOL_ADMIN;
  state.insertError = null;
  state.logError = null;
  state.inserts = [];
});

describe("POST /api/console/groups", () => {
  test("creates a group in the actor's tenant with a trimmed name and logs it", async () => {
    const result = await post({ name: "  A그룹 ", tenantId: "other" });

    expect(result).toMatchObject({ status: 200, body: { groupId: "group-1" } });
    expect(result.body).toEqual({ groupId: "group-1" });
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(createGroupResponseSchema.parse(result.body)).toEqual({
      groupId: "group-1",
    });
    expect(groupInsert()).toEqual({ tenant_id: "tenant-1", name: "A그룹" });
    expect(
      state.inserts.find((i) => i.table === "admin_access_logs")?.row,
    ).toMatchObject({
      action: "update",
      resource_key: "classGroup",
      target_id: "group-1",
      tenant_id: "tenant-1",
      meta: { op: "create", name: "A그룹" },
    });
  });

  test("a homeroom teacher is refused (403) and nothing is inserted", async () => {
    state.actor = { ...SCHOOL_ADMIN, kind: "homeroom", class_ids: ["c-1"] };
    expect((await post({ name: "A그룹" })).status).toBe(403);
    expect(state.inserts).toEqual([]);
  });

  test("a duplicate name is 409 GROUP_EXISTS and not logged", async () => {
    state.insertError = { code: "23505" };
    expect(await post({ name: "A그룹" })).toMatchObject({
      status: 409,
      body: { code: "GROUP_EXISTS", detail: "이미 있는 그룹 이름이에요." },
    });
    expect(state.inserts.map((i) => i.table)).toEqual(["class_groups"]);
  });

  test.each([
    ["missing", {}],
    ["blank", { name: "   " }],
    ["not a string", { name: 3 }],
  ])("a %s name is a 400", async (_n, body) => {
    expect(await post(body)).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_FAILED" },
    });
    expect(state.inserts).toEqual([]);
  });

  test("a failed audit write fails the request (500)", async () => {
    state.logError = { message: "db down" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post({ name: "A그룹" })).status).toBe(500);
  });
});
