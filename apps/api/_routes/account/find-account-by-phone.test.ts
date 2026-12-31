// POST /api/find-account-by-phone 계약 검증: accounts 응답(아이디 가림과 소속 이름), 인증 확인, 조회 순서.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { findAccountByPhone } from "#api/_routes/account/find-account-by-phone.js";

const app = createRootApp().route(
  "/api/find-account-by-phone",
  findAccountByPhone,
);

let db: FakeDb;

async function request(body: unknown) {
  const response = await app.request("/api/find-account-by-phone", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const find = () => request({ phone: "010-1234-5678" });

beforeEach(() => {
  db = createFakeDb({
    tables: {
      tenants: [
        { id: "t-school", name: "한빛중학교" },
        { id: "t-academy", name: "새봄학원" },
      ],
      phone_verifications: [
        {
          id: "v1",
          phone: "01012345678",
          purpose: "find_account",
          consumed_at: null,
          verified_at: new Date().toISOString(),
          created_at: "2026-11-06T00:00:00Z",
        },
      ],
      profiles: [
        {
          id: "p1",
          email: "kim@example.com",
          username: "kimminsu",
          phone: "01012345678",
          member_type: "student",
          tenant_id: "t-school",
        },
        {
          id: "p2",
          email: "kim2@example.com",
          username: "abcd",
          phone: "010-1234-5678",
          member_type: "student",
          tenant_id: "t-academy",
        },
        {
          id: "p3",
          email: "old@example.com",
          username: null,
          phone: "01012345678",
          member_type: "student",
          tenant_id: null,
        },
      ],
    },
  });
  state.db = createFakeSupabase(db);
});

describe("find-account-by-phone accounts", () => {
  test("계정마다 가린 이메일과 소속 이름이 나오고 아이디는 나오지 않는다", async () => {
    const res = await find();
    expect(res.status).toBe(200);
    expect((res.body as { accounts: unknown[] }).accounts).toEqual([
      { maskedEmail: "ki****@ex***.com", tenantName: "한빛중학교" },
      { maskedEmail: "ki****@ex***.com", tenantName: "새봄학원" },
      { maskedEmail: "ol****@ex***.com", tenantName: null },
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/kimminsu|kim\*\*\*/);
  });

  test("선생님 계정은 가린 로그인 아이디만 나오고 합성 이메일은 나오지 않는다", async () => {
    db.tables.profiles?.push({
      id: "p4",
      email: "teach012345678@teacher.schoolmentor.kr",
      username: "teach012345678",
      phone: "01012345678",
      member_type: "teacher",
      tenant_id: "t-school",
    });
    const res = await find();
    expect((res.body as { accounts: unknown[] }).accounts[3]).toEqual({
      maskedId: "tea***********",
      tenantName: "한빛중학교",
    });
    expect(
      JSON.stringify((res.body as { accounts: unknown[] }).accounts),
    ).not.toContain("teacher.schoolmentor.kr");
  });

  test("기존 masked_email 필드는 그대로 나온다", async () => {
    const res = await find();
    expect(res.body).toMatchObject({
      found: true,
      via: "phone",
      masked_emails: [
        "ki****@ex***.com",
        "ki****@ex***.com",
        "ol****@ex***.com",
      ],
    });
  });
});

describe("find-account-by-phone 발급 계정", () => {
  const student = {
    id: "p9",
    email: "kid@example.com",
    username: "kid",
    phone: null,
    guardian_phone: "01012345678",
    member_type: "student",
    tenant_id: "t-school",
  };
  const issued = (email: string | null) => ({
    id: "p10",
    email,
    username: "wp27abcd",
    phone: "01012345678",
    member_type: "parent",
    tenant_id: null,
  });

  beforeEach(() => {
    db.tables.issued_accounts = [{ profile_id: "p10" }];
  });

  test.each([
    ["이메일이 비어 있는", null],
    ["합성 이메일이 든", "wp27abcd@teacher.schoolmentor.kr"],
    ["이메일을 직접 바꾼", "changed@example.com"],
  ])(
    "%s 발급 학부모가 있어도 그 번호로 가입한 기존 학생을 찾는다",
    async (_name, email) => {
      db.tables.profiles = [issued(email), student];

      const res = await find();

      expect(res.body).toMatchObject({
        found: true,
        via: "guardian_phone",
        masked_emails: ["ki****@ex***.com"],
        accounts: [{ maskedEmail: "ki****@ex***.com" }],
      });
      expect((res.body as { accounts: unknown[] }).accounts).toHaveLength(1);
    },
  );

  test("발급 계정만 있으면 found false 다", async () => {
    db.tables.profiles = [issued("changed@example.com")];

    const res = await find();

    expect(res.body).toMatchObject({ found: false });
  });
});

describe("find-account-by-phone 응답과 실패", () => {
  test("번호가 휴대폰 형식이 아니면 400 invalid_phone", async () => {
    const res = await request({ phone: "123" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "invalid_phone",
      detail: "휴대폰 번호 형식이 올바르지 않습니다.",
    });
  });

  test("번호가 없는 본문도 400 invalid_phone", async () => {
    const res = await request({});
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "invalid_phone" });
  });

  test("통과한 인증이 없으면 401 phone_not_verified 이고 계정을 읽지 않는다", async () => {
    db.tables.phone_verifications = [];
    const res = await find();
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      code: "phone_not_verified",
      detail: "휴대폰 인증을 먼저 완료해 주세요.",
    });
  });

  test("인증한 지 10분이 지나면 401 phone_not_verified", async () => {
    const [verification] = db.tables.phone_verifications ?? [];
    if (verification) {
      verification.verified_at = new Date(
        Date.now() - 10 * 60 * 1000 - 1000,
      ).toISOString();
    }
    const res = await find();
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "phone_not_verified" });
  });

  test("조회하면 인증을 소비하고 응답에 ok 필드가 없다", async () => {
    const res = await find();
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("ok");
    expect(db.tables.phone_verifications?.[0]?.consumed_at).toEqual(
      expect.any(String),
    );
  });

  test("번호로 가입한 계정이 없으면 found false 와 안내 문구", async () => {
    db.tables.profiles = [];
    const res = await find();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      found: false,
      detail: "해당 번호로 등록된 계정이 없습니다.",
    });
  });

  test("본인 번호 계정이 없으면 학부모 번호로 등록한 계정을 via guardian_phone 으로 준다", async () => {
    db.tables.profiles = [
      {
        id: "p9",
        email: "kid@example.com",
        username: "kid",
        phone: null,
        guardian_phone: "01012345678",
        member_type: "student",
        tenant_id: "t-school",
      },
    ];
    const res = await find();
    expect(res.body).toMatchObject({
      found: true,
      via: "guardian_phone",
      masked_email: "ki****@ex***.com",
    });
  });
});

describe("find-account-by-phone 인증 동시 사용", () => {
  test("읽은 뒤 다른 요청이 먼저 소비했으면 401 phone_not_verified 이고 계정을 주지 않는다", async () => {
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

    const res = await find();

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "phone_not_verified" });
    expect(res.body).not.toHaveProperty("accounts");
  });

  test("같은 인증으로 동시에 두 번 조회하면 하나만 계정을 받는다", async () => {
    const results = await Promise.all([find(), find()]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });
});

describe("find-account-by-phone 조회 순서", () => {
  type Rows = { data: unknown; error: unknown };

  function deferred() {
    let resolve: (value: Rows) => void = () => {};
    const promise = new Promise<Rows>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  // 인증 확인과 소비는 바로 답하고, profiles 읽기 둘(phone, guardian_phone)만 우리가 푼다.
  function fakeAdmin(
    phoneRead: Promise<Rows>,
    guardianRead: Promise<Rows>,
    events: string[],
  ) {
    const verification = {
      data: { id: "v1", verified_at: new Date().toISOString() },
      error: null,
    };
    const ok = { data: null, error: null };
    const chain = (final: () => unknown) => {
      const self: Record<string, unknown> = {};
      for (const name of ["select", "eq", "is", "not", "order", "limit"]) {
        self[name] = () => self;
      }
      self.maybeSingle = () => Promise.resolve(verification);
      self.update = () => ({
        eq: () => ({
          is: () => ({
            select: () =>
              Promise.resolve({ data: [{ id: "v1" }], error: null }),
          }),
        }),
      });
      self.or = (filter: string) => {
        events.push(
          filter.includes("guardian_phone") ? "guardian-start" : "phone-start",
        );
        return { returns: () => final() };
      };
      return self;
    };
    return {
      from: (table: string) =>
        table === "phone_verifications"
          ? chain(() => Promise.resolve(ok))
          : {
              select: () => ({
                not: () => ({
                  or: (filter: string) => {
                    events.push(
                      filter.includes("guardian_phone")
                        ? "guardian-start"
                        : "phone-start",
                    );
                    return {
                      returns: () =>
                        filter.includes("guardian_phone")
                          ? guardianRead
                          : phoneRead,
                    };
                  },
                }),
              }),
            },
    };
  }

  const row = {
    email: "a@example.com",
    username: null,
    member_type: "student",
    tenants: null,
  };

  test("본인 번호 읽기와 학부모 번호 읽기를 함께 시작한다", async () => {
    const events: string[] = [];
    const phoneRead = deferred();
    const guardianRead = deferred();
    state.db = fakeAdmin(phoneRead.promise, guardianRead.promise, events);

    const pending = find();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["phone-start", "guardian-start"]);

    phoneRead.resolve({ data: [row], error: null });
    guardianRead.resolve({ data: [], error: null });
    const res = await pending;
    expect(res.body).toMatchObject({ found: true, via: "phone" });
  });

  test("본인 번호 계정이 있으면 학부모 번호 읽기가 실패해도 쓰지 않는다", async () => {
    const events: string[] = [];
    state.db = fakeAdmin(
      Promise.resolve({ data: [row], error: null }),
      Promise.resolve({ data: null, error: new Error("guardian down") }),
      events,
    );
    const res = await find();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ found: true, via: "phone" });
  });

  test("본인 번호 읽기 오류가 학부모 번호 읽기 오류보다 먼저 응답을 정한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const events: string[] = [];
    state.db = fakeAdmin(
      Promise.resolve({ data: null, error: new Error("phone down") }),
      Promise.resolve({ data: [row], error: null }),
      events,
    );
    const res = await find();
    expect(res.status).toBe(500);
    expect(console.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ message: "phone down" }),
    );
  });
});
