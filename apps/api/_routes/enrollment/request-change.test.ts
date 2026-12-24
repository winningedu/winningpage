// POST /api/enrollment/request-change 계약 검증.
// 학생 본인 토큰으로 만든 클라이언트로 fn_request_enrollment_change 를 불러 auth.uid() 가 학생이 되게 한다.

import { requestChangeResponse } from "@winning/shared/enrollment/request-change.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

const state = vi.hoisted(() => ({
  result: { data: "chg-1", error: null } as { data: unknown; error: unknown },
  userRpc: [] as { name: string; args: Record<string, unknown> }[],
  adminRpc: [] as string[],
  tokens: [] as string[],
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
    rpc: (name: string) => {
      state.adminRpc.push(name);
      return Promise.resolve({ data: null, error: null });
    },
  }),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => {
    state.tokens.push(token);
    return {
      rpc: (name: string, args: Record<string, unknown>) => {
        state.userRpc.push({ name, args });
        return Promise.resolve(state.result);
      },
    };
  },
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/enrollment/request-change" };

const post = (body: unknown, authorization = "Bearer student-token") =>
  callRoute(route, { method: "POST", body, headers: { authorization } });

const BODY = { grade: "고2", groupName: "A그룹", className: "3", number: 12 };

beforeEach(() => {
  state.result = { data: "chg-1", error: null };
  state.userRpc = [];
  state.adminRpc = [];
  state.tokens = [];
});

describe("POST /api/enrollment/request-change", () => {
  test("a request without a bearer token is 401 and calls nothing", async () => {
    const result = await callRoute(route, {
      method: "POST",
      body: BODY,
      headers: { authorization: "" },
    });

    expect(result.status).toBe(401);
    expect(state.userRpc).toEqual([]);
  });

  test("calls the request RPC as the student with the student's own token only", async () => {
    const result = await post(BODY);

    expect(result).toMatchObject({ status: 200, body: { changeId: "chg-1" } });
    expect(requestChangeResponse.safeParse(result.body).success).toBe(true);
    expect(Object.keys(result.body as object)).not.toContain("ok");
    expect(state.tokens).toEqual(["student-token"]);
    expect(state.userRpc).toEqual([
      {
        name: "fn_request_enrollment_change",
        args: {
          p_to_grade: "고2",
          p_to_group_name: "A그룹",
          p_to_class_name: "3",
          p_to_number: 12,
        },
      },
    ]);
    expect(state.adminRpc).toEqual([]);
  });

  test("omitted fields go as null and a student id in the body is ignored", async () => {
    await post({ className: "3", studentId: "someone-else" });

    expect(state.userRpc[0]?.args).toEqual({
      p_to_grade: null,
      p_to_group_name: null,
      p_to_class_name: "3",
      p_to_number: null,
    });
  });

  test("blank group and class names go as null so the current class is kept", async () => {
    await post({ groupName: " ", className: "", number: 7 });

    expect(state.userRpc[0]?.args).toEqual({
      p_to_grade: null,
      p_to_group_name: null,
      p_to_class_name: null,
      p_to_number: 7,
    });
  });

  test.each([
    ["WC198", 403, "PREMIUM_CLASS_REQUEST"],
    ["WC082", 409, "REQUEST_PENDING"],
    ["WC081", 404, "NOT_FOUND"],
    ["WC080", 400, "GROUP_NOT_REGISTERED"],
    ["23503", 400, "INVALID_CLASS"],
  ])("%s maps to %i %s", async (pgCode, status, code) => {
    state.result = { data: null, error: { code: pgCode } };
    expect(await post(BODY)).toMatchObject({
      status,
      body: { code },
    });
  });

  test("an unknown RPC failure is 500", async () => {
    state.result = { data: null, error: { code: "XX000" } };
    expect((await post(BODY)).status).toBe(500);
  });

  test.each(["반", "0", "00반"])(
    "class name '%s' is a 400 CLASS_INVALID before the RPC",
    async (className) => {
      expect(await post({ ...BODY, className })).toMatchObject({
        status: 400,
        body: {
          code: "CLASS_INVALID",
          detail: "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
        },
      });
      expect(state.userRpc).toEqual([]);
    },
  );

  test("a class name with the trailing 반 or leading zeros goes to the DB as digits", async () => {
    await post({ className: " 03반 " });

    expect(state.userRpc[0]?.args).toMatchObject({ p_to_class_name: "3" });
  });

  test.each([
    ["nothing to change", {}],
    ["unknown grade", { grade: "고4" }],
    ["number out of range", { number: 0 }],
    ["class name not a string", { className: 3 }],
  ])("%s is a 400 before the RPC", async (_name, body) => {
    expect(await post(body)).toMatchObject({
      status: 400,
      body: { code: "BAD_REQUEST" },
    });
    expect(state.userRpc).toEqual([]);
  });
});
