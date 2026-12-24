// 가릴 칸이 있는 섹션(premiumConsults, refundLedger)의 목록, 한 줄, contact, export (A3, A4, A5, REV-01#16.3).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createSectionAdmin,
  createSectionDb,
  type SectionDb,
  seedAdmin,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  db: null as unknown as SectionDb,
}));

// 감사 행 적재까지 본다(전역 목을 푼다).
vi.unmock("#api/_lib/accessLog/adminWrite.js");

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createSectionAdmin(kit.state, kit.db),
}));

import { app } from "#api/_routes/app.js";

const ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const ROW = {
  id: ID,
  name: "김상담",
  phone: "010-1111-2222",
  email: "consult@example.com",
  created_at: "2026-01-01T00:00:00Z",
};
const MASKED = { ...ROW, phone: "010-****-2222", email: "co*****@example.com" };
const BASE = "/api/admin/sections";

const call = (path: string, query: Record<string, string>) =>
  callRoute({ app, path: `${BASE}${path}` }, { query });

const logs = () => kit.db.tables.admin_access_logs ?? [];

function seed(level: "view" | "edit" | "download", key = "premiumConsults") {
  seedAdmin(kit.state, level, key);
}

beforeEach(() => {
  kit.state = createKitState();
  kit.db = createSectionDb({
    premium_consult_requests: [{ ...ROW }],
    admin_refund_ledger: [{ id: "l1", processed_at: "2026-01-01T00:00:00Z" }],
    admin_access_logs: [],
  });
});

describe("목록과 한 줄 (A3)", () => {
  test("목록에 원본 번호와 이메일이 없다(edit 권한이어도)", async () => {
    seed("edit");
    const r = await call("/:key", { key: "premiumConsults" });
    expect(r.status).toBe(200);
    expect((r.body as { items: unknown[] }).items).toEqual([MASKED]);
  });

  test("view 권한의 한 줄에는 원본이 없다", async () => {
    seed("view");
    const r = await call("/:key/:id", { key: "premiumConsults", id: ID });
    expect(r.body).toEqual(MASKED);
  });

  test("edit 권한의 한 줄은 편집 폼이 쓰는 원본이다", async () => {
    seed("edit");
    const r = await call("/:key/:id", { key: "premiumConsults", id: ID });
    expect(r.body).toEqual(ROW);
  });
});

describe("GET /:key/:id/contact (A4)", () => {
  test("view 권한이면 원본 칸만 주고 unmask 기록이 1행 남는다", async () => {
    seed("view");
    const r = await call("/:key/:id/contact", {
      key: "premiumConsults",
      id: ID,
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ phone: ROW.phone, email: ROW.email });
    await vi.waitFor(() => expect(logs()).toHaveLength(1));
    expect(logs()[0]).toMatchObject({
      action: "unmask",
      resource_key: "premiumConsults",
      target_id: ID,
    });
  });

  test("가릴 칸이 없는 섹션은 400", async () => {
    seed("view", "notices");
    const r = await call("/:key/:id/contact", { key: "notices", id: "n1" });
    expect(r.status).toBe(400);
  });
});

describe("GET /:key/export (A5)", () => {
  test.each(["premiumConsults", "refundLedger", "refundRequests"])(
    "%s: view 권한은 403",
    async (key) => {
      seed("view", key);
      expect((await call("/:key/export", { key })).status).toBe(403);
    },
  );

  test("edit 만 있어도 되는 일반 섹션 export 는 view 로 열린다", async () => {
    seed("view", "admissionResults");
    kit.db.tables.admission_results = [];
    const r = await call("/:key/export", { key: "admissionResults" });
    expect(r.status).toBe(200);
  });

  test("download 권한이면 원본과 download 기록", async () => {
    seed("download");
    const r = await call("/:key/export", { key: "premiumConsults" });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [ROW], next: null });
    await vi.waitFor(() => expect(logs()).toHaveLength(1));
    expect(logs()[0]).toMatchObject({ action: "download", row_count: 1 });
  });

  test("download 권한이면 refundRequests 를 내보내고 건수를 남긴다", async () => {
    seed("download", "refundRequests");
    kit.db.tables.admin_refund_request_entries = [{ id: "q1" }];
    const r = await call("/:key/export", { key: "refundRequests" });
    expect(r.body).toEqual({ items: [{ id: "q1" }], next: null });
    await vi.waitFor(() => expect(logs()).toHaveLength(1));
    expect(logs()[0]).toMatchObject({ action: "download", row_count: 1 });
  });

  test("refundRequests 는 목록, 한 줄, export 어디서도 계좌 칸을 읽지 않는다", async () => {
    seed("download", "refundRequests");
    kit.db.tables.admin_refund_request_entries = [{ id: "q1" }];
    kit.db.tables.refund_requests = [{ id: "q1" }];
    await call("/:key", { key: "refundRequests" });
    await call("/:key/:id", { key: "refundRequests", id: "q1" });
    await call("/:key/export", { key: "refundRequests" });

    const reads = kit.db.calls.filter(({ table }) =>
      ["admin_refund_request_entries", "refund_requests"].includes(table),
    );
    expect(reads).toHaveLength(3);
    for (const { columns } of reads) {
      const names = columns?.split(", ");
      expect(names).toContain("id");
      for (const column of [
        "refund_bank",
        "refund_account",
        "refund_holder",
        "toss_cancel",
      ]) {
        expect(names).not.toContain(column);
      }
    }
  });

  test("download 권한이면 refundLedger 도 내보낸다", async () => {
    seed("download", "refundLedger");
    const r = await call("/:key/export", { key: "refundLedger" });
    expect(r.status).toBe(200);
  });
});

describe("프리미엄 상담 목록의 학생과 처리자", () => {
  const embedded = (student: unknown, handler: unknown) => {
    kit.db.tables.premium_consult_requests = [
      { ...ROW, student_name: student, handler_name: handler },
    ];
  };
  const NAMES = { student_name: "이학생", handler_name: "박관리" };

  test("목록, 한 줄, export 가 이름만 글자로 준다", async () => {
    embedded({ name: "이학생" }, { name: "박관리" });
    seed("download");
    const list = await call("/:key", { key: "premiumConsults" });
    const one = await call("/:key/:id", { key: "premiumConsults", id: ID });
    const file = await call("/:key/export", { key: "premiumConsults" });
    expect(list.body).toMatchObject({ items: [NAMES] });
    expect(one.body).toMatchObject(NAMES);
    expect(file.body).toMatchObject({ items: [NAMES] });
    const reads = kit.db.calls.filter(
      (c) => c.table === "premium_consult_requests",
    );
    expect(reads).toHaveLength(3);
    for (const { columns } of reads) {
      expect(columns).toContain(
        "student_name:profiles!premium_consult_requests_student_id_fkey(name)",
      );
      expect(columns).toContain(
        "handler_name:profiles!premium_consult_requests_handled_by_fkey(name)",
      );
    }
  });

  test("학생 없는 옛 요청은 두 열이 빈다", async () => {
    embedded(null, null);
    seed("edit");
    const list = await call("/:key", { key: "premiumConsults" });
    expect(list.body).toMatchObject({
      items: [{ student_name: "", handler_name: "" }],
    });
  });

  const patch = (values: Record<string, unknown>) =>
    callRoute(
      { app, path: `${BASE}/:key/:id` },
      {
        method: "PATCH",
        query: { key: "premiumConsults", id: ID },
        body: { values },
      },
    );
  const stored = () => kit.db.tables.premium_consult_requests?.[0];
  const before = (status: string) => {
    kit.db.tables.premium_consult_requests = [
      { ...ROW, status, handled_by: "earlier-admin" },
    ];
  };

  test("상태를 바꾼 관리자가 처리자가 된다", async () => {
    seed("edit");
    before("new");
    expect((await patch({ status: "contacted" })).status).toBe(200);
    expect(stored()).toMatchObject({ status: "contacted" });
    expect(stored()?.handled_by).not.toBe("earlier-admin");
    expect(stored()?.handled_by).toBeTruthy();
  });

  test("상태가 그대로인 저장은 처리자를 바꾸지 않는다", async () => {
    seed("edit");
    before("contacted");
    await patch({ status: "contacted", admin_note: "메모" });
    expect(stored()).toMatchObject({
      admin_note: "메모",
      handled_by: "earlier-admin",
    });
  });

  const updates = () =>
    kit.db.calls
      .filter((c) => c.table === "premium_consult_requests")
      .flatMap((c) => (c.op === "update" ? [c.values] : []));

  test("상태는 처리자와 함께 쓰는 한 문장에서만 쓴다", async () => {
    seed("edit");
    before("new");
    await patch({ status: "contacted", admin_note: "메모" });
    expect(updates()).toEqual([
      { status: "contacted", handled_by: "admin-1" },
      { admin_note: "메모" },
    ]);
  });

  test.each(["new", "contacted"])(
    "상태만 보낸 저장은(이전 상태 %s) 빈 수정 없이 행을 돌려준다",
    async (status) => {
      seed("edit");
      before(status);
      const r = await patch({ status: "contacted" });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ id: ID, status: "contacted" });
      expect(updates()).toEqual([
        { status: "contacted", handled_by: "admin-1" },
      ]);
    },
  );

  test("상태만 보낸 저장에서 행이 없으면 404 다", async () => {
    seed("edit");
    kit.db.tables.premium_consult_requests = [];
    expect((await patch({ status: "contacted" })).status).toBe(404);
  });
});
