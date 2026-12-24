// POST /api/enrollment/join-tenant 계약 검증(기타 소속 학생이 소속코드로 기관을 옮긴다, 결정 96, 98).
// 학생 id 는 토큰에서만 정한다. 반은 필수, 번호는 선택(1~99)이다(98.10). 이동은 DB 함수 한 번의 트랜잭션이다.

import { joinTenantResponse } from "@winning/shared/enrollment/join-tenant.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (...keys: string[]) => {
    for (const key of keys) if (process.env[key]) return process.env[key];
    return "";
  },
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/enrollment/join-tenant" };

const post = (body: unknown) => callRoute(route, { method: "POST", body });

const BODY = {
  code: " abc23456 ",
  grade: "고2",
  groupName: "A그룹",
  className: "3",
  number: 12,
};

const JOINED = {
  data: [{ tenant_id: "t-1", tenant_name: "가나학원", enrollment_id: "e-1" }],
  error: null,
};

beforeEach(() => {
  kit.state = createKitState();
  kit.state.user = { id: "student-1", email: "s@example.com" };
  kit.state.rpc.fn_catch_all_join_tenant = () => JOINED;
  process.env.SITE = "schoolmentor";
});

afterEach(() => {
  delete process.env.SITE;
});

describe("POST /api/enrollment/join-tenant", () => {
  test("moves the token's student with the trimmed code and enrollment fields, ignoring ids in the body", async () => {
    const calls: Record<string, unknown>[] = [];
    kit.state.rpc.fn_catch_all_join_tenant = (args) => {
      calls.push(args);
      return JOINED;
    };

    const r = await post({ ...BODY, userId: "other", tenantId: "other" });

    expect(calls).toEqual([
      {
        p_user: "student-1",
        p_code: "abc23456",
        p_grade: "고2",
        p_group_name: "A그룹",
        p_class_name: "3",
        p_number: 12,
      },
    ]);
    expect(joinTenantResponse.safeParse(r.body).success).toBe(true);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      tenantId: "t-1",
      tenantName: "가나학원",
      enrollmentId: "e-1",
    });
  });

  test("number and group are optional and go to the DB as null", async () => {
    const calls: Record<string, unknown>[] = [];
    kit.state.rpc.fn_catch_all_join_tenant = (args) => {
      calls.push(args);
      return JOINED;
    };

    const r = await post({ code: "ABC23456", grade: "고1", className: "7" });

    expect(r.status).toBe(200);
    expect(calls[0]).toMatchObject({ p_group_name: null, p_number: null });
  });

  test.each([
    ["no class name", { ...BODY, className: undefined }, "CLASS_REQUIRED"],
    ["blank class name", { ...BODY, className: "  " }, "CLASS_REQUIRED"],
    ["no code", { ...BODY, code: " " }, "BAD_REQUEST"],
    ["unknown grade", { ...BODY, grade: "고4" }, "BAD_REQUEST"],
    ["number 0", { ...BODY, number: 0 }, "BAD_REQUEST"],
    ["number 100", { ...BODY, number: 100 }, "BAD_REQUEST"],
    ["number as text", { ...BODY, number: "12" }, "BAD_REQUEST"],
  ])("%s is a 400 before any DB call", async (_name, body, code) => {
    const join = vi.fn();
    kit.state.rpc.fn_catch_all_join_tenant = join;

    expect(await post(body)).toMatchObject({
      status: 400,
      body: { code },
    });
    expect(join).not.toHaveBeenCalled();
  });

  test.each(["반", "0", "00반"])(
    "class name '%s' is a 400 CLASS_INVALID before any DB call",
    async (className) => {
      const join = vi.fn();
      kit.state.rpc.fn_catch_all_join_tenant = join;

      expect(await post({ ...BODY, className })).toMatchObject({
        status: 400,
        body: {
          code: "CLASS_INVALID",
          detail: "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
        },
      });
      expect(join).not.toHaveBeenCalled();
    },
  );

  test.each([
    ["3반", "3"],
    [" 03 ", "3"],
    ["A반", "A"],
    ["B 반", "B"],
    ["12반", "12"],
  ])("class name '%s' goes to the DB as '%s'", async (className, want) => {
    const calls: Record<string, unknown>[] = [];
    kit.state.rpc.fn_catch_all_join_tenant = (args) => {
      calls.push(args);
      return JOINED;
    };

    await post({ ...BODY, className });

    expect(calls[0]).toMatchObject({ p_class_name: want });
  });

  test("a code that matches no institution is 404 TENANT_NOT_FOUND", async () => {
    kit.state.rpc.fn_catch_all_join_tenant = () => ({ data: [], error: null });

    expect(await post(BODY)).toMatchObject({
      status: 404,
      body: { code: "TENANT_NOT_FOUND" },
    });
  });

  test.each([
    ["WC098", 403, "NOT_CATCH_ALL"],
    ["WC068", 429, "TOO_MANY_ATTEMPTS"],
    ["WC096", 409, "PHONE_TAKEN"],
    ["WC080", 400, "GROUP_NOT_REGISTERED"],
    ["WC079", 409, "ALREADY_ASSIGNED"],
    ["WC094", 403, "NOT_STUDENT"],
    ["WC103", 403, "QA_ACCOUNT_RESTRICTED"],
  ])("%s maps to %i %s with a Korean message", async (pgCode, status, code) => {
    kit.state.rpc.fn_catch_all_join_tenant = () => ({
      data: null,
      error: { code: pgCode, details: "홍길동" },
    });

    const r = await post(BODY);

    expect(r.status).toBe(status);
    expect(r.body).toMatchObject({ code });
    const message = (r.body as { detail: string }).detail;
    expect(message).toMatch(/요\.$/);
    // 번호를 쓰는 다른 학생의 이름은 응답에 싣지 않는다.
    expect(JSON.stringify(r.body)).not.toContain("홍길동");
  });

  test.each([
    ["홍길동", "NUMBER_TAKEN_SAME_NAME", "이미 가입 내역이 있습니다"],
    ["김철수", "NUMBER_TAKEN_OTHER", "동일한 학년, 반, 번호의 학생이"],
  ])(
    "WC077 holder %s maps to 409 %s with the signup message",
    async (holder, code, messagePart) => {
      kit.state.rows.profiles = () => ({ name: "홍길동" });
      kit.state.rpc.fn_catch_all_join_tenant = () => ({
        data: null,
        error: { code: "WC077", details: holder },
      });

      const r = await post(BODY);

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code });
      const message = (r.body as { detail: string }).detail;
      expect(message).toContain(messagePart);
      // 번호를 쓰는 학생의 이름은 응답에 싣지 않는다.
      expect(JSON.stringify(r.body)).not.toContain("김철수");
    },
  );

  test.each([
    ["40P01", "다른 작업과 겹쳤어요. 잠시 뒤 다시 시도해 주세요."],
    [
      "55P03",
      "다른 작업이 끝나길 기다리다 멈췄어요. 잠시 뒤 다시 시도해 주세요.",
    ],
    [
      "57014",
      "다른 작업이 끝나길 기다리다 멈췄어요. 잠시 뒤 다시 시도해 주세요.",
    ],
  ])("%s 는 409 TRY_AGAIN 으로 바꾼다", async (pgCode, message) => {
    kit.state.rpc.fn_catch_all_join_tenant = () => ({
      data: null,
      error: { code: pgCode },
    });

    expect(await post(BODY)).toMatchObject({
      status: 409,
      body: { code: "TRY_AGAIN", detail: message },
    });
  });

  test("an unknown RPC failure is 500", async () => {
    kit.state.rpc.fn_catch_all_join_tenant = () => ({
      data: null,
      error: { code: "XX000" },
    });
    expect((await post(BODY)).status).toBe(500);
  });

  test("outside Schoolmentor it is 404 and nothing is moved", async () => {
    delete process.env.SITE;
    const join = vi.fn();
    kit.state.rpc.fn_catch_all_join_tenant = join;

    expect((await post(BODY)).status).toBe(404);
    expect(join).not.toHaveBeenCalled();
  });
});

describe("POST /api/enrollment/join-tenant 의 사이트", () => {
  test("위닝에는 없는 주소라 404 NOT_FOUND 다", async () => {
    process.env.SITE = "winning";

    expect(await post({ ...BODY })).toMatchObject({
      status: 404,
      body: { code: "NOT_FOUND", detail: "찾을 수 없어요." },
    });
  });
});
