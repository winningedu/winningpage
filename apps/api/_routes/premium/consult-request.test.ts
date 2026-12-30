// POST /api/premium/consult-request: 재등록 상담 요청(COM-009). 쓰기는 fn_premium_request_consult 하나다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ userId: "", db: null as unknown }));

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({
    userId: state.userId,
    user: { id: state.userId },
    token: "t",
  }),
}));
const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { userFactory } from "#api/_lib/hono/factory.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { user } from "#api/_lib/hono/user.js";
import { premiumMember } from "#api/_lib/premium/access.js";
import { premium } from "#api/_routes/premium/app.js";

// 새 프리미엄 전용 경로가 기본으로 다는 문을 보는 시험용 경로.
const memberOnly = userFactory
  .createApp()
  .get(
    "/",
    user({ unhandledMessage: "실패", logLabel: "[test]" }),
    premiumMember(),
    (c) => c.json({ ok: true }),
  );

const app = createRootApp()
  .route("/api/premium", premium)
  .route("/api/member-only", memberOnly);

let db: FakeDb;
let writes: Record<string, unknown>[];
let failAfterWrite = false;

function seed() {
  writes = [];
  failAfterWrite = false;
  const keys = new Map<string, { status?: unknown; body?: unknown }>();
  const id = (a: Record<string, unknown>) => `${a.p_user}|${a.p_key}`;
  db = createFakeDb({
    tables: {
      profiles: [
        { id: "student-1", member_type: "student", tenant_id: "premium-1" },
        { id: "outsider", member_type: "student", tenant_id: null },
        { id: "parent-1", member_type: "parent", tenant_id: null },
      ],
      premium_designations: [
        {
          student_id: "student-1",
          contract_parent_id: "parent-1",
          tenant_id: "premium-1",
          start_date: "2026-01-02",
          time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
          released_at: null,
          tenant: { school_year: 2026 },
          student: { id: "student-1", is_active: true },
        },
      ],
      student_enrollments: [
        {
          student_id: "student-1",
          tenant_id: "premium-1",
          school_year: 2026,
          status: "active",
          grade: "고3",
        },
      ],
      premium_rounds: [],
      parent_child_links: [
        { parent_id: "parent-1", student_id: "student-1", status: "approved" },
      ],
    },
    rpcs: {
      fn_premium_in_period: () => false,
      fn_local_date: () => "2026-07-01",
      fn_premium_request_consult: (args) => {
        writes.push(args);
        const requests = db.tables.premium_consult_requests ?? [];
        db.tables.premium_consult_requests = requests;
        requests.push({
          id: writes.length,
          student_id: args.p_student,
          service: args.p_service,
          status: "new",
        });
        if (failAfterWrite) throw { message: "connection lost" };
        return [{ request_id: writes.length, notification_ids: [] }];
      },
      fn_idempotency_claim: (args) => {
        const row = keys.get(id(args));
        if (!row) {
          keys.set(id(args), {});
          return { state: "claimed" };
        }
        return { state: "done", status: row.status, body: row.body };
      },
      fn_idempotency_complete: (args) => {
        keys.set(id(args), { status: args.p_status, body: args.p_body });
      },
      fn_idempotency_release: (args) => {
        keys.delete(id(args));
      },
    },
  });
  state.db = createFakeSupabase(db);
}

async function request(userId: string, key = "k-1") {
  state.userId = userId;
  const res = await app.request("/api/premium/consult-request", {
    method: "POST",
    headers: { "idempotency-key": key },
  });
  return { status: res.status, body: await res.json() };
}

async function requestOption(userId: string, item: string, key = "k-1") {
  state.userId = userId;
  const res = await app.request("/api/premium/consult-request/option", {
    method: "POST",
    headers: { "idempotency-key": key, "content-type": "application/json" },
    body: JSON.stringify({ item }),
  });
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  seed();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/premium/consult-request", () => {
  test("COM-009 종료 뒤의 학생은 요청한 학생 본인의 상담 요청을 남긴다", async () => {
    expect(await request("student-1")).toEqual({
      status: 201,
      body: { requestId: 1 },
    });
    expect(writes).toEqual([
      { p_student: "student-1", p_service: "재등록", p_message: "" },
    ]);
  });

  test("COM-009 응답을 못 받고 같은 키로 다시 보내도 요청은 하나다", async () => {
    await request("student-1");
    expect(await request("student-1")).toEqual({
      status: 201,
      body: { requestId: 1 },
    });
    expect(writes).toHaveLength(1);
  });

  test("COM-009 쓰기가 끝났는지 모르는 실패 뒤에 같은 키로 다시 보내도 다시 쓰지 않는다", async () => {
    failAfterWrite = true;
    expect((await request("student-1")).status).toBe(500);
    failAfterWrite = false;
    expect((await request("student-1")).status).toBe(500);
    expect(writes).toHaveLength(1);
  });

  test("COM-009 학부모와 지정된 적 없는 학생은 403 이고 쓰지 않는다", async () => {
    expect((await request("parent-1")).status).toBe(403);
    expect(await request("outsider", "k-2")).toMatchObject({
      status: 403,
      body: { code: "PREMIUM_NOT_MEMBER" },
    });
    expect(writes).toEqual([]);
  });

  test("COM-002 시작 전의 학생은 403 이고 쓰지 않는다", async () => {
    db.rpcs.fn_local_date = () => "2026-01-01";
    expect(await request("student-1")).toMatchObject({
      status: 403,
      body: { code: "PREMIUM_NOT_STARTED" },
    });
    expect(writes).toEqual([]);
  });

  test("DB 가 거절하면(WC190) 409 이고 같은 키로 다시 시도할 수 있다", async () => {
    const write = db.rpcs.fn_premium_request_consult as () => unknown;
    db.rpcs.fn_premium_request_consult = () => {
      throw { code: "WC190", message: "premium_phone_missing" };
    };
    expect(await request("student-1")).toMatchObject({
      status: 409,
      body: { code: "PREMIUM_CONSULT_REJECTED" },
    });
    db.rpcs.fn_premium_request_consult = write;
    expect((await request("student-1")).status).toBe(201);
  });

  const row = (patch: Record<string, unknown> = {}) => ({
    id: 10,
    student_id: "student-1",
    service: "재등록",
    status: "new",
    ...patch,
  });

  test("COM-009 처리 전인 재등록 요청이 있으면 새 키로 보내도 409 이고 쓰지 않는다", async () => {
    db.tables.premium_consult_requests = [row()];
    expect(await request("student-1")).toMatchObject({
      status: 409,
      body: { code: "PREMIUM_CONSULT_ALREADY_SENT" },
    });
    expect(writes).toEqual([]);
  });

  test.each(["contacted", "done", "cancelled"])(
    "COM-009 앞 요청이 %s 이면 새로 만든다",
    async (status) => {
      db.tables.premium_consult_requests = [row({ status })];
      expect((await request("student-1")).status).toBe(201);
      expect(writes).toHaveLength(1);
    },
  );

  test("COM-009 다른 학생의 요청과 다른 상담 서비스의 요청은 막지 않는다", async () => {
    db.tables.premium_consult_requests = [
      row({ student_id: "student-2" }),
      row({ id: 11, service: "입시 상담" }),
    ];
    expect((await request("student-1")).status).toBe(201);
    expect(writes).toHaveLength(1);
  });

  test("COM-009 앞 요청 조회가 실패하면 통과시키지 않는다", async () => {
    const client = createFakeSupabase(db);
    const failed = {
      select: () => failed,
      eq: () => failed,
      limit: async () => ({ data: null, error: { message: "read failed" } }),
    };
    state.db = {
      ...client,
      from: (table: string) =>
        table === "premium_consult_requests" ? failed : client.from(table),
    };
    expect((await request("student-1")).status).toBe(500);
    expect(writes).toEqual([]);
  });

  test("COM-009 종료 뒤의 학생은 다른 프리미엄 전용 경로에서는 403 이다", async () => {
    state.userId = "student-1";
    const res = await app.request("/api/member-only");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "PREMIUM_ENDED" });
  });
});

describe("POST /api/premium/consult-request/option", () => {
  beforeEach(() => {
    db.rpcs.fn_premium_in_period = () => true;
  });

  test("P14 고3 학생의 옵션 상담 요청은 service 에 옵션 이름을 남긴다", async () => {
    expect(await requestOption("student-1", "자기소개서")).toEqual({
      status: 201,
      body: { requestId: 1 },
    });
    expect(writes).toEqual([
      {
        p_student: "student-1",
        p_service: "자기소개서(과기원, 사관학교)",
        p_message: "",
      },
    ]);
  });

  const setGrade = (grade: string | null) => {
    db.tables.student_enrollments = [
      {
        student_id: "student-1",
        tenant_id: "premium-1",
        school_year: 2026,
        status: "active",
        grade,
      },
    ];
  };

  test.each(["고2", null])(
    "P14 학년이 %s 이면 고3 전용 옵션은 409 이고 쓰지 않는다",
    async (grade) => {
      setGrade(grade);
      expect(await requestOption("student-1", "수시카드 리포트")).toMatchObject(
        {
          status: 409,
          body: { code: "PREMIUM_CONSULT_REJECTED" },
        },
      );
      expect(writes).toEqual([]);
    },
  );

  test("P14 미술활동보고서는 학년을 묻지 않는다", async () => {
    setGrade(null);
    expect((await requestOption("student-1", "미술활동보고서")).status).toBe(
      201,
    );
  });

  const registered = (patch: Record<string, unknown> = {}) => ({
    id: "r-1",
    student_id: "student-1",
    school_year: 2026,
    item: "수시면접",
    round: 1,
    status: "등록",
    ...patch,
  });

  test("P14 이미 등록한 옵션은 409 이고 쓰지 않는다", async () => {
    db.tables.premium_rounds = [registered()];
    expect(await requestOption("student-1", "수시면접")).toMatchObject({
      status: 409,
      body: { code: "PREMIUM_CONSULT_REJECTED" },
    });
    expect(writes).toEqual([]);
  });

  test.each([{ status: "해제" }, { school_year: 2025 }])(
    "P14 해제했거나 지난 학년도에 등록한 옵션은 받는다 %o",
    async (patch) => {
      db.tables.premium_rounds = [registered(patch)];
      expect((await requestOption("student-1", "수시면접")).status).toBe(201);
    },
  );

  test("P14 학부모는 403 이고 쓰지 않는다", async () => {
    expect((await requestOption("parent-1", "수시면접")).status).toBe(403);
    expect(writes).toEqual([]);
  });

  test("P14 이용 기간이 끝난 학생은 403 이고 쓰지 않는다", async () => {
    db.rpcs.fn_premium_in_period = () => false;
    expect(await requestOption("student-1", "수시면접")).toMatchObject({
      status: 403,
      body: { code: "PREMIUM_ENDED" },
    });
    expect(writes).toEqual([]);
  });

  test("P14 같은 키와 새 키의 재전송 모두 요청은 하나다", async () => {
    await requestOption("student-1", "수시면접");
    expect((await requestOption("student-1", "수시면접")).body).toEqual({
      requestId: 1,
    });
    expect(await requestOption("student-1", "수시면접", "k-2")).toMatchObject({
      status: 409,
      body: { code: "PREMIUM_CONSULT_ALREADY_SENT" },
    });
    expect(writes).toHaveLength(1);
  });

  test("P14 옵션이 아닌 항목은 400 이다", async () => {
    expect((await requestOption("student-1", "내신결과 상담")).status).toBe(
      400,
    );
    expect(writes).toEqual([]);
  });
});

describe("상담 요청 알림톡(N-07)", () => {
  beforeEach(() => {
    seed();
    outbound.fetch.mockReset().mockRejectedValue(new Error("network down"));
    vi.stubEnv("ALIGO_CHANNEL", "");
    vi.stubEnv("ALIGO_DRY_RUN", "");
    vi.stubEnv("ALIGO_SENDER_KEY", "sender-key");
    vi.stubEnv("ALIGO_TPL_PREMIUM_CONSULT", "tpl-consult");
    db.tables.premium_notifications = [
      {
        id: "n1",
        recipient_id: "admin-1",
        student_id: "student-1",
        designation_id: "d1",
        notification_id: "N-07",
        event_key: "N-07:admin-1:1",
      },
    ];
    db.tables.profiles?.push({ id: "admin-1", phone: "01000000004" });
    Object.assign(db.tables.profiles?.[0] ?? {}, { name: "김하늘" });
    const write = db.rpcs.fn_premium_request_consult;
    db.rpcs.fn_premium_request_consult = (args) => {
      write?.(args);
      return [{ request_id: 1, notification_ids: ["n1"] }];
    };
  });
  afterEach(() => vi.unstubAllEnvs());

  test("벤더 응답을 기다리지 않고 담당자에게 상담 요청을 알린다", async () => {
    outbound.fetch.mockReset().mockReturnValue(new Promise(() => {}));

    expect((await request("student-1")).status).toBe(201);

    await vi.waitFor(() => expect(outbound.fetch).toHaveBeenCalledTimes(1));
    const sent = new URLSearchParams(outbound.fetch.mock.calls[0]?.[1].body);
    expect(sent.get("receiver_1")).toBe("01000000004");
    expect(sent.get("tpl_code")).toBe("tpl-consult");
    expect(sent.get("message_1")).toContain("김하늘 학생이");
  });

  test("벤더가 실패해도 요청은 성공이고 같은 키의 재전송은 다시 보내지 않는다", async () => {
    expect((await request("student-1")).status).toBe(201);
    expect((await request("student-1")).status).toBe(201);

    await vi.waitFor(() => expect(outbound.fetch).toHaveBeenCalledTimes(1));
  });
});
