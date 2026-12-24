// POST /api/enrollment/self-assign 계약 검증.
// fn_enrollment_join 은 service_role 전용이라 서버가 학생 id(토큰)와 기관(프로필)을 직접 정해 넘긴다. 본문의 id 는 쓰지 않는다.

import { selfAssignResponse } from "@winning/shared/enrollment/self-assign.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

const state = vi.hoisted(() => ({
  profileTenant: "tenant-1" as string | null,
  joinResult: {
    data: [{ enrollment_id: "enr-1", class_id: "class-1", version: 2 }],
    error: null,
  } as { data: unknown; error: unknown },
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  profileFilters: [] as [string, unknown][],
  catchAll: false,
  productKind: "일반",
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "student-1" } },
        error: null,
      }),
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ name, args });
      return Promise.resolve(state.joinResult);
    },
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          state.profileFilters.push([col, val]);
          return chain;
        },
        maybeSingle: () =>
          Promise.resolve({
            data:
              table === "tenants"
                ? {
                    school_year: 2026,
                    org_type: "학교",
                    is_catch_all: state.catchAll,
                    product_kind: state.productKind,
                  }
                : state.profileTenant
                  ? { tenant_id: state.profileTenant }
                  : { tenant_id: null },
            error: null,
          }),
      };
      return chain;
    },
  }),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/enrollment/self-assign" };

const post = (body: unknown) =>
  callRoute(route, {
    method: "POST",
    body,
    headers: { authorization: "Bearer student-token" },
  });

const BODY = { grade: "고2", groupName: "A그룹", className: "3", number: 12 };

beforeEach(() => {
  state.profileTenant = "tenant-1";
  state.joinResult = {
    data: [{ enrollment_id: "enr-1", class_id: "class-1", version: 2 }],
    error: null,
  };
  state.rpcCalls = [];
  state.profileFilters = [];
  state.catchAll = false;
  state.productKind = "일반";
});

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/enrollment/self-assign", () => {
  test("스쿨멘토에서 기타 소속은 서버가 거절하고 RPC 를 부르지 않는다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    state.catchAll = true;
    const result = await post(BODY);
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ code: "FORBIDDEN" });
    expect(state.rpcCalls).toHaveLength(0);
  });

  test("프리미엄 기관 학생은 서버가 거절하고 RPC 를 부르지 않는다", async () => {
    state.productKind = "프리미엄";
    const result = await post(BODY);
    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({
      code: "FORBIDDEN",
      detail: "위닝에듀 프리미엄 회원은 반을 직접 정할 수 없어요.",
    });
    expect(state.rpcCalls).toHaveLength(0);
  });

  test("위닝은 기타 소속 표시가 있어도 거절하지 않고 가입시킨다", async () => {
    vi.stubEnv("SITE", "winning");
    state.catchAll = true;
    const result = await post(BODY);
    expect(result.status).toBe(200);
    expect(state.rpcCalls).toHaveLength(1);
  });

  test("joins as the token's student in the profile's tenant, ignoring ids in the body", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    const result = await post({ ...BODY, studentId: "x", tenantId: "other" });

    expect(result).toMatchObject({
      status: 200,
      body: { enrollmentId: "enr-1", classId: "class-1", version: 2 },
    });
    expect(selfAssignResponse.safeParse(result.body).success).toBe(true);
    expect(Object.keys(result.body as object)).not.toContain("ok");
    // 프로필(토큰의 학생)에서 기관을 정한 뒤 그 기관만 읽는다. 본문의 tenantId 는 어디에도 쓰지 않는다.
    expect(state.profileFilters).toEqual([
      ["id", "student-1"],
      ["id", "tenant-1"],
    ]);
    expect(state.rpcCalls).toEqual([
      {
        name: "fn_enrollment_join",
        args: {
          p_student: "student-1",
          p_tenant: "tenant-1",
          p_grade: "고2",
          p_group_name: "A그룹",
          p_class_name: "3",
          p_number: 12,
        },
      },
    ]);
  });

  test("a student without an institution gets 404 and no RPC call", async () => {
    state.profileTenant = null;
    expect(await post(BODY)).toMatchObject({
      status: 404,
      body: { code: "NOT_FOUND" },
    });
    expect(state.rpcCalls).toEqual([]);
  });

  test.each([
    ["WC079", 409, "ALREADY_ASSIGNED"],
    ["WC077", 409, "NUMBER_TAKEN"],
    ["WC080", 400, "GROUP_NOT_REGISTERED"],
  ])("%s maps to %i %s", async (pgCode, status, code) => {
    state.joinResult = { data: null, error: { code: pgCode } };
    expect(await post(BODY)).toMatchObject({
      status,
      body: { code },
    });
  });

  test("an unknown RPC failure is 500", async () => {
    state.joinResult = { data: null, error: { code: "XX000" } };
    expect((await post(BODY)).status).toBe(500);
  });

  test.each(["반", "0", "00반"])(
    "class name '%s' is a 400 CLASS_INVALID before any lookup",
    async (className) => {
      expect(await post({ ...BODY, className })).toMatchObject({
        status: 400,
        body: {
          code: "CLASS_INVALID",
          detail: "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
        },
      });
      expect(state.rpcCalls).toEqual([]);
    },
  );

  test.each([
    ["3반", "3"],
    [" 03 ", "3"],
    ["A반", "A"],
    ["B 반", "B"],
  ])("class name '%s' goes to the DB as '%s'", async (className, want) => {
    await post({ ...BODY, className });

    expect(state.rpcCalls[0]?.args).toMatchObject({ p_class_name: want });
  });

  test.each([
    ["no grade", { className: "3" }],
    ["no class name", { grade: "고2" }],
    ["unknown grade", { ...BODY, grade: "고4" }],
    ["number out of range", { ...BODY, number: 100 }],
  ])("%s is a 400 before any lookup", async (_name, body) => {
    expect(await post(body)).toMatchObject({
      status: 400,
      body: { code: "BAD_REQUEST" },
    });
    expect(state.rpcCalls).toEqual([]);
  });
});
