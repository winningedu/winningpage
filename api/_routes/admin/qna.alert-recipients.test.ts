// GET, PUT /api/admin/qna/alert-recipients 계약 검증. 새 문의 알림을 받는 직원 id 목록을 app_settings 한 키에 둔다.
// 응답은 지금도 본사 관리자인 직원의 id 와 이름만 주고 번호는 주지 않는다. 저장은 updatedAt 이 같을 때만 한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "#api/_lib/adminRoute.testkit.js";
import { CONSULT_ALERT_RECIPIENTS_KEY } from "#api/_lib/consult/notify.js";
import {
  createQnaStore,
  dbTime,
  type QnaStore,
  qnaTables,
} from "#api/_lib/qna/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown, audit: vi.fn() }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/accessLog/adminWrite.js", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("#api/_lib/accessLog/adminWrite.js")
  >()),
  scheduleAdminAudit: kit.audit,
}));

import {
  adminAlertRecipientsSchema,
  QNA_ADMIN_ERROR,
} from "@winning/shared/qna/admin.js";
import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/qna/alert-recipients" };
const A1 = "00000000-0000-4000-8000-0000000000a1";
const A2 = "00000000-0000-4000-8000-0000000000a2";
const A3 = "00000000-0000-4000-8000-0000000000a3";
const SUSPENDED = "00000000-0000-4000-8000-0000000000b1";

let store: QnaStore;

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

function saved(ids: string[]) {
  store.app_settings = [
    {
      key: CONSULT_ALERT_RECIPIENTS_KEY,
      value: ids,
      updated_at: dbTime(0),
    },
  ];
}

beforeEach(() => {
  kit.audit.mockClear();
  store = createQnaStore({
    admin_member_directory: [
      { profile_id: A1, member_name: "김본사", status: "active" },
      { profile_id: A2, member_name: "이운영", status: "active" },
      { profile_id: A3, member_name: "박관리", status: "active" },
      { profile_id: SUSPENDED, member_name: "이정지", status: "suspended" },
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/qna/alert-recipients", () => {
  test("권한이 없으면 403 이고 설정을 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await callRoute(route);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain("app_settings");
  });

  test("저장한 적이 없으면 빈 목록과 null updatedAt 을 준다", async () => {
    setup("view");
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    expect(adminAlertRecipientsSchema.parse(r.body)).toEqual({
      items: [],
      updatedAt: null,
    });
  });

  test("고른 직원을 저장한 순서대로 id 와 이름만 주고 더는 관리자가 아닌 직원은 뺀다", async () => {
    saved([A2, SUSPENDED, A1]);
    store.profiles = [{ id: A1, phone: "010-9999-8888" }];
    setup("view");
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    expect(adminAlertRecipientsSchema.parse(r.body)).toEqual({
      items: [
        { id: A2, name: "이운영" },
        { id: A1, name: "김본사" },
      ],
      updatedAt: dbTime(0),
    });
    expect(JSON.stringify(r.body)).not.toContain("9999");
  });
});

function put(body: Record<string, unknown>) {
  return callRoute(route, { method: "PUT", body });
}

describe("PUT /api/admin/qna/alert-recipients", () => {
  test("view 권한이면 403 이고 아무것도 쓰지 않는다", async () => {
    setup("view");
    const r = await put({ updatedAt: null, ids: [A1] });
    expect(r.status).toBe(403);
    expect(store.app_settings).toEqual([]);
  });

  test("처음 저장하면 목록을 한 키에 쓰고 이름과 새 updatedAt 을 준다", async () => {
    setup("edit");
    const r = await put({ updatedAt: null, ids: [A2, A1] });
    expect(r.status).toBe(200);
    expect(store.app_settings).toHaveLength(1);
    expect(store.app_settings[0]).toMatchObject({
      key: CONSULT_ALERT_RECIPIENTS_KEY,
      value: [A2, A1],
    });
    expect(adminAlertRecipientsSchema.parse(r.body)).toEqual({
      items: [
        { id: A2, name: "이운영" },
        { id: A1, name: "김본사" },
      ],
      updatedAt: store.app_settings[0]?.updated_at,
    });
  });
});

describe("PUT 갱신과 동시 저장", () => {
  test("받은 updatedAt 과 같으면 목록을 바꾸고 새 updatedAt 을 준다", async () => {
    saved([A1]);
    setup("edit");
    const r = await put({ updatedAt: dbTime(0), ids: [A1, A3] });
    expect(r.status).toBe(200);
    expect(store.app_settings[0]?.value).toEqual([A1, A3]);
    const body = adminAlertRecipientsSchema.parse(r.body);
    expect(body.updatedAt).not.toBe(dbTime(0));
    expect(body.updatedAt).toBe(store.app_settings[0]?.updated_at);
    expect(body.items.map((item) => item.id)).toEqual([A1, A3]);
  });

  test("다른 관리자가 먼저 고쳤으면 409 이고 목록이 그대로다", async () => {
    saved([A1]);
    setup("edit");
    const r = await put({ updatedAt: dbTime(30), ids: [A2] });
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe(QNA_ADMIN_ERROR.STALE);
    expect(store.app_settings[0]?.value).toEqual([A1]);
  });

  test("처음 저장이라 보냈는데 그 사이 다른 관리자가 저장했으면 409 이다", async () => {
    saved([A1]);
    setup("edit");
    const r = await put({ updatedAt: null, ids: [A2] });
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe(QNA_ADMIN_ERROR.STALE);
    expect(store.app_settings[0]?.value).toEqual([A1]);
  });
});

describe("PUT 검증", () => {
  test("본사 관리자가 아닌 직원이 하나라도 있으면 400 이고 아무것도 쓰지 않는다", async () => {
    saved([A1]);
    setup("edit");
    for (const stranger of [
      SUSPENDED,
      "00000000-0000-4000-8000-0000000000ff",
    ]) {
      const r = await put({ updatedAt: dbTime(0), ids: [A2, stranger] });
      expect(r.status).toBe(400);
      expect(problemCode(r.body)).toBe(QNA_ADMIN_ERROR.ALERT_RECIPIENT_INVALID);
    }
    expect(store.app_settings[0]?.value).toEqual([A1]);
    expect(store.app_settings[0]?.updated_at).toBe(dbTime(0));
  });

  test.each([
    [
      "열한 명",
      Array.from(
        { length: 11 },
        (_, i) =>
          `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
      ),
    ],
    ["같은 직원 두 번", [A1, A1]],
    ["uuid 가 아닌 값", ["not-a-uuid"]],
  ])("%s 이면 400 VALIDATION_FAILED 이다", async (_name, ids) => {
    setup("edit");
    const r = await put({ updatedAt: null, ids });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(store.app_settings).toEqual([]);
  });

  test("빈 목록은 알림을 끄는 저장으로 받는다", async () => {
    saved([A1]);
    setup("edit");
    const r = await put({ updatedAt: dbTime(0), ids: [] });
    expect(r.status).toBe(200);
    expect(store.app_settings[0]?.value).toEqual([]);
    expect(adminAlertRecipientsSchema.parse(r.body).items).toEqual([]);
  });

  test("열 명까지는 받는다", async () => {
    const ids = Array.from(
      { length: 10 },
      (_, i) =>
        `00000000-0000-4000-8000-0000000002${String(i).padStart(2, "0")}`,
    );
    store.admin_member_directory = ids.map((id, i) => ({
      profile_id: id,
      member_name: `직원${i}`,
      status: "active",
    }));
    setup("edit");
    const r = await put({ updatedAt: null, ids });
    expect(r.status).toBe(200);
    expect(store.app_settings[0]?.value).toEqual(ids);
  });

  test("저장 요청은 다른 쓰기처럼 감사 행을 예약한다", async () => {
    setup("edit");
    await put({ updatedAt: null, ids: [A1] });
    expect(kit.audit).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ requestedKey: "qnaPosts" }),
    );
  });
});
