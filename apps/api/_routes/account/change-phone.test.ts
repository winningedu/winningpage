// POST /api/change-phone 의 번호 중복 검사.
// 전역 번호 유일 인덱스가 기관별 인덱스로 바뀌어 DB 가 더 이상 전역 중복을 막지 않으므로
// 핸들러가 직접 본다: 스쿨멘토는 같은 기관 안(소속 없음은 소속 없는 계정끼리), 그 밖의 사이트는 전체.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { changePhone } from "#api/_routes/account/change-phone.js";

const app = createRootApp().route("/api/change-phone", changePhone);

let db: FakeDb;

const profile = (id: string) => db.tables.profiles?.find((p) => p.id === id);

const change = async (
  body: Record<string, unknown> = {},
  headers: Record<string, string> = { authorization: "Bearer token" },
) => {
  const response = await app.request("/api/change-phone", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ phone: "010-1234-5678", ...body }),
  });
  return { status: response.status, body: await response.json() };
};

function setup(
  me: { tenant_id: string | null },
  others: Record<string, unknown>[],
) {
  db = createFakeDb({
    tables: {
      phone_verifications: [
        {
          id: "v1",
          phone: "01012345678",
          purpose: "phone_change",
          consumed_at: null,
          verified_at: "2026-11-06T00:00:00Z",
          expires_at: "2999-01-01T00:00:00Z",
          created_at: "2026-11-06T00:00:00Z",
        },
      ],
      profiles: [
        {
          id: "me",
          phone: "010-0000-0000",
          member_type: "student",
          ...me,
        },
        ...others,
      ],
    },
  });
  const supabase = createFakeSupabase(db);
  Object.assign(supabase.auth, {
    getUser: async () => ({ data: { user: { id: "me" } }, error: null }),
  });
  state.db = supabase;
}

const other = (tenant_id: string | null, phone = "01012345678") => ({
  id: "other",
  phone,
  member_type: "student",
  tenant_id,
});

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.SITE = "schoolmentor";
});

afterEach(() => vi.restoreAllMocks());

describe("change-phone 번호 중복", () => {
  test("스쿨멘토: 같은 기관에 있는 번호면 409 phone_taken 이고 바꾸지 않는다", async () => {
    setup({ tenant_id: "t1" }, [other("t1", "010-1234-5678")]);

    const res = await change();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "phone_taken" });
    expect(profile("me")?.phone).toBe("010-0000-0000");
    expect(db.tables.phone_verifications?.[0]?.consumed_at).toBeNull();
  });

  test("스쿨멘토: 다른 기관에만 있는 번호는 바꿀 수 있다", async () => {
    setup({ tenant_id: "t1" }, [other("t2")]);

    const res = await change();

    expect(res.status).toBe(200);
    expect(profile("me")?.phone).toBe("010-1234-5678");
  });

  test("스쿨멘토: 소속 없는 계정은 소속 없는 계정끼리만 중복을 본다", async () => {
    setup({ tenant_id: null }, [other("t2")]);
    expect((await change()).status).toBe(200);

    setup({ tenant_id: null }, [other(null)]);
    expect((await change()).status).toBe(409);
  });

  test("위닝: 다른 기관에 있어도 전체에서 중복으로 막는다", async () => {
    process.env.SITE = "winning";
    setup({ tenant_id: "t1" }, [other("t2")]);

    const res = await change();

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "phone_taken" });
  });

  test("내 현재 번호와 같은 번호로 바꾸는 것은 중복이 아니다", async () => {
    setup({ tenant_id: "t1" }, []);
    Object.assign(profile("me") ?? {}, { phone: "01012345678" });

    expect((await change()).status).toBe(200);
  });

  test("학부모 번호(target guardian)는 중복 검사 대상이 아니다", async () => {
    setup({ tenant_id: "t1" }, [other("t1")]);
    Object.assign(db.tables.phone_verifications?.[0] ?? {}, {
      purpose: "guardian_change",
    });

    const res = await change({ target: "guardian" });

    expect(res.status).toBe(200);
  });
});

describe("change-phone 인증과 입력", () => {
  test("번호 형식이 틀리면 토큰보다 먼저 400 invalid_phone 이다", async () => {
    setup({ tenant_id: "t1" }, []);

    const res = await change({ phone: "123" }, {});

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "invalid_phone" });
  });

  test("토큰이 없으면 401 not_authenticated 와 '로그인이 필요합니다.' 다", async () => {
    setup({ tenant_id: "t1" }, []);

    const res = await change({}, {});

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      code: "not_authenticated",
      detail: "로그인이 필요합니다.",
    });
  });

  test("토큰이 유효하지 않으면 401 not_authenticated 와 만료 문구다", async () => {
    setup({ tenant_id: "t1" }, []);
    Object.assign((state.db as { auth: object }).auth, {
      getUser: async () => ({
        data: { user: null },
        error: { message: "bad" },
      }),
    });

    const res = await change();

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      code: "not_authenticated",
      detail: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
    });
  });

  test("phone 이 문자열이 아니면 400 VALIDATION_FAILED 다", async () => {
    setup({ tenant_id: "t1" }, []);

    const res = await change({ phone: 1012345678 });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("change-phone 인증 이력", () => {
  test("인증된 건이 없으면 400 not_verified 이고 바꾸지 않는다", async () => {
    setup({ tenant_id: "t1" }, []);
    Object.assign(db.tables.phone_verifications?.[0] ?? {}, {
      verified_at: null,
    });

    const res = await change();

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "not_verified",
      detail: "인증번호 확인을 먼저 완료해 주세요.",
    });
    expect(profile("me")?.phone).toBe("010-0000-0000");
  });

  test("만료된 건은 not_verified 다", async () => {
    setup({ tenant_id: "t1" }, []);
    Object.assign(db.tables.phone_verifications?.[0] ?? {}, {
      expires_at: "2020-01-01T00:00:00Z",
    });

    expect((await change()).body).toMatchObject({ code: "not_verified" });
  });

  test("purpose 가 target 과 다르면 not_verified 다", async () => {
    setup({ tenant_id: "t1" }, []);

    const res = await change({ target: "guardian" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "not_verified" });
  });
});

describe("change-phone 반영", () => {
  test("성공하면 입력 원문과 target 을 돌려주고 인증 건을 소비한다", async () => {
    setup({ tenant_id: "t1" }, []);

    const res = await change();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ phone: "010-1234-5678", target: "self" });
    expect(profile("me")?.phone).toBe("010-1234-5678");
    expect(db.tables.phone_verifications?.[0]?.consumed_at).toEqual(
      expect.any(String),
    );
  });

  test("guardian 이면 guardian_phone 만 바꾼다", async () => {
    setup({ tenant_id: "t1" }, []);
    Object.assign(db.tables.phone_verifications?.[0] ?? {}, {
      purpose: "guardian_change",
    });

    const res = await change({ target: "guardian" });

    expect(res.body).toEqual({ phone: "010-1234-5678", target: "guardian" });
    expect(profile("me")?.guardian_phone).toBe("010-1234-5678");
    expect(profile("me")?.phone).toBe("010-0000-0000");
  });
});

describe("change-phone 인증 동시 사용", () => {
  // 인증 건을 읽은 뒤 소비하기 전에 다른 요청이 같은 건을 먼저 소비한 상황을 만든다.
  function consumeAfterRead() {
    const supabase = state.db as { from: (table: string) => object };
    const from = supabase.from.bind(supabase);
    let reads = 0;
    supabase.from = (table: string) => {
      const query = from(table) as {
        then: (
          a: (v: unknown) => unknown,
          b: (e: unknown) => unknown,
        ) => unknown;
      };
      if (table !== "phone_verifications" || reads++ > 0) return query;
      return new Proxy(query, {
        get(target, prop, receiver) {
          if (prop !== "then") return Reflect.get(target, prop, receiver);
          return (
            onfulfilled: (v: unknown) => unknown,
            onrejected: (e: unknown) => unknown,
          ) =>
            target.then((value) => {
              Object.assign(db.tables.phone_verifications?.[0] ?? {}, {
                consumed_at: "2026-12-03T00:00:00Z",
              });
              return onfulfilled(value);
            }, onrejected);
        },
      });
    };
  }

  test("읽은 뒤 다른 요청이 먼저 소비했으면 400 not_verified 이고 번호를 바꾸지 않는다", async () => {
    setup({ tenant_id: "t1" }, []);
    consumeAfterRead();

    const res = await change();

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "not_verified",
      detail: "인증번호 확인을 먼저 완료해 주세요.",
    });
    expect(profile("me")?.phone).toBe("010-0000-0000");
  });

  test("같은 인증으로 동시에 두 번 바꾸면 하나만 성공한다", async () => {
    setup({ tenant_id: "t1" }, []);

    const results = await Promise.all([change(), change()]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });
});

describe("change-phone 읽기 순서", () => {
  // 인증 이력 읽기와 번호 소유자 읽기는 사용자와 번호로 정해져 함께 시작하고,
  // 결과는 원래 순서(인증 500/400, 번호 409)대로 본다.
  function gateReads(tables: string[]) {
    const supabase = state.db as { from: (table: string) => object };
    const started: string[] = [];
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const from = supabase.from.bind(supabase);
    supabase.from = (table: string) => {
      const query = from(table) as {
        then: (
          a: (v: unknown) => unknown,
          b: (e: unknown) => unknown,
        ) => unknown;
      };
      if (!tables.includes(table)) return query;
      return new Proxy(query, {
        get(target, prop, receiver) {
          if (prop !== "then") return Reflect.get(target, prop, receiver);
          return (
            onfulfilled: (v: unknown) => unknown,
            onrejected: (e: unknown) => unknown,
          ) => {
            started.push(table);
            return gate.then(() => target.then(onfulfilled, onrejected));
          };
        },
      });
    };
    return { started, open };
  }

  test("인증 이력 읽기와 번호 소유자 읽기를 함께 시작한다", async () => {
    setup({ tenant_id: "t1" }, []);
    const reads = gateReads(["phone_verifications", "profiles"]);

    const pending = change();
    await vi.waitFor(() => expect(reads.started).toHaveLength(2));
    expect(reads.started).toContain("phone_verifications");
    expect(reads.started).toContain("profiles");
    reads.open();

    expect((await pending).status).toBe(200);
  });

  test("인증이 안 됐으면 소유자 읽기가 던져도 400 not_verified 다", async () => {
    setup({ tenant_id: "t1" }, []);
    Object.assign(db.tables.phone_verifications?.[0] ?? {}, {
      verified_at: null,
    });
    const supabase = state.db as { from: (table: string) => object };
    const from = supabase.from.bind(supabase);
    supabase.from = (table: string) => {
      if (table === "profiles") throw new Error("owners read failed");
      return from(table);
    };

    const res = await change();

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "not_verified" });
  });

  test("인증은 됐고 소유자 읽기가 던지면 500 unknown 이다", async () => {
    setup({ tenant_id: "t1" }, []);
    const supabase = state.db as { from: (table: string) => object };
    const from = supabase.from.bind(supabase);
    supabase.from = (table: string) => {
      if (table === "profiles") throw new Error("owners read failed");
      return from(table);
    };

    const res = await change();

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({
      code: "unknown",
      detail: "번호 변경 중 오류가 발생했습니다.",
    });
  });

  test("번호가 이미 쓰이고 인증도 안 됐으면 400 이 409 보다 먼저다", async () => {
    setup({ tenant_id: "t1" }, [other("t1", "010-1234-5678")]);
    Object.assign(db.tables.phone_verifications?.[0] ?? {}, {
      verified_at: null,
    });

    expect((await change()).status).toBe(400);
  });
});
