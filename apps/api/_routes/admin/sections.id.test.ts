// GET, PATCH, DELETE /api/admin/sections/:key/:id 계약 검증.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { SECTIONS } from "#api/_lib/admin-sections/registry.js";
import {
  createSectionAdmin,
  createSectionDb,
  type SectionDb,
  seedAdmin,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { createFakeStorage } from "#api/_lib/admin-uploads/storageTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  db: null as unknown as SectionDb,
  fake: null as unknown as { storage: unknown },
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...createSectionAdmin(kit.state, kit.db),
    storage: kit.fake.storage,
  }),
}));

import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/sections/:key/:id" };

const call = (method: string, key: string, id: string, body?: unknown) =>
  callRoute(handler, { method: method, query: { key, id }, body: body });

beforeEach(() => {
  kit.state = createKitState();
  kit.db = createSectionDb({});
  kit.fake = createFakeStorage();
});

describe("GET /api/admin/sections/:key/:id", () => {
  // 목록은 일부 열만 읽으므로 수정 창과 삭제가 쓰는 행은 모든 열이어야 한다.
  test.each([
    "specialHighschoolRates",
    "acceptanceRates",
    "specialHighschool",
    "admissionCaseLogos",
    "admissionUniversities",
    "trendingDepartments",
    "admissionSusiJungsi",
    "admissionGuidelines",
    "winningSuhaengTopicDb",
    "winningSuhaengResourceDb",
    "winningBaseData",
    "winningDbInputs",
  ] as const)("%s 한 행은 모든 열을 읽는다", async (key) => {
    seedAdmin(kit.state, "view", key);
    kit.db.tables[SECTIONS[key].table] = [
      { id: "7", category: "susi", ...SECTIONS[key].fixedValues },
    ];
    const r = await call("GET", key, "7");
    expect(r.status).toBe(200);
    expect(kit.db.calls.at(-1)?.columns).toBe("*");
  });

  test("table 에서 한 행을 읽는다(listTable 이 아니라)", async () => {
    seedAdmin(kit.state, "view", "refundRequests");
    kit.db.tables.refund_requests = [{ id: "7", reason: "단순 변심" }];
    kit.db.tables.admin_refund_request_entries = [];
    const r = await call("GET", "refundRequests", "7");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: "7", reason: "단순 변심" });
    expect(kit.db.calls[0]?.table).toBe("refund_requests");
  });

  test("환불 신청 한 줄은 table 에 있는 칸만 이름으로 읽고 계좌 칸은 싣지 않는다", async () => {
    seedAdmin(kit.state, "view", "refundRequests");
    kit.db.tables.refund_requests = [{ id: "7" }];
    await call("GET", "refundRequests", "7");
    expect(kit.db.calls[0]?.table).toBe("refund_requests");
    expect(kit.db.calls[0]?.columns?.split(", ")).toEqual([
      "id",
      "order_id",
      "order_name",
      "amount",
      "refund_method",
      "reason",
      "created_at",
      "completed_at",
      "status",
      "approval_status",
      "requested_by",
      "student_profile_id",
      "within_withdrawal",
      "account_parent_named",
    ]);
  });

  test("읽을 칸을 정하지 않은 섹션의 한 줄은 전부 읽는다", async () => {
    seedAdmin(kit.state, "view", "faqs");
    kit.db.tables.faqs = [{ id: "f1" }];
    await call("GET", "faqs", "f1");
    expect(kit.db.calls[0]?.columns).toBe("*");
  });

  test("없으면 404 NOT_FOUND", async () => {
    seedAdmin(kit.state, "view", "faqs");
    kit.db.tables.faqs = [];
    const r = await call("GET", "faqs", "nope");
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
  });

  test("모르는 섹션 키는 400", async () => {
    seedAdmin(kit.state, "view", "faqs");
    expect((await call("GET", "zzz", "1")).status).toBe(400);
  });
});

describe("PATCH /api/admin/sections/:key/:id", () => {
  test("allowUpdate 가 꺼진 섹션은 수정을 거절한다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [{ id: "f1", question: "old" }];
    const entry = SECTIONS.faqs;
    entry.allowUpdate = false;
    try {
      const r = await call("PATCH", "faqs", "f1", {
        values: { question: "n" },
      });
      expect(r.status).toBe(400);
    } finally {
      entry.allowUpdate = true;
    }
    expect(kit.db.tables.faqs[0]?.question).toBe("old");
  });

  test("고친 행을 돌려주고 보호 컬럼은 뗀다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [{ id: "f1", question: "old", sort_order: 5 }];
    const r = await call("PATCH", "faqs", "f1", {
      values: { id: "x", updated_at: "t", question: "new" },
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: "f1", question: "new" });
    const update = kit.db.calls.find((c) => c.op === "update");
    expect(update?.values).toEqual({ question: "new" });
    expect(update?.filters).toEqual([["id", "eq", "f1"]]);
  });

  describe("임시 업로드", () => {
    const UUID = "123e4567-e89b-12d3-a456-426614174000";
    const NAME = `${UUID}.image_url.hero.png`;
    const tmpUrl = (name: string) =>
      `https://storage.test/storage/v1/object/sign/admin-uploads-tmp/${name}?token=t`;

    test("수정에서도 임시 URL 을 옮기고 공개 URL 을 저장한다", async () => {
      kit.fake = createFakeStorage({ "admin-uploads-tmp": [NAME] });
      seedAdmin(kit.state, "edit", "banners");
      kit.db.tables.banners = [{ id: "b1", image_url: "old" }];

      const r = await call("PATCH", "banners", "b1", {
        values: { image_url: tmpUrl(NAME) },
      });

      const publicUrl = `https://storage.test/storage/v1/object/public/banners/landing/hero/${UUID}-hero.png`;
      expect(r.status).toBe(200);
      expect(kit.db.tables.banners[0]?.image_url).toBe(publicUrl);
    });

    test("이미 옮긴 파일을 다시 저장해도 성공한다", async () => {
      kit.fake = createFakeStorage({
        banners: [`landing/hero/${UUID}-hero.png`],
      });
      seedAdmin(kit.state, "edit", "banners");
      kit.db.tables.banners = [{ id: "b1", image_url: "old" }];
      const r = await call("PATCH", "banners", "b1", {
        values: { image_url: tmpUrl(NAME) },
      });
      expect(r.status).toBe(200);
    });

    test("임시 파일이 사라졌으면 409 UPLOAD_EXPIRED 이고 행은 그대로", async () => {
      seedAdmin(kit.state, "edit", "banners");
      kit.db.tables.banners = [{ id: "b1", image_url: "old", sort_order: 1 }];

      const r = await call("PATCH", "banners", "b1", {
        values: { sort_order: 1, image_url: tmpUrl(NAME) },
      });

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: "UPLOAD_EXPIRED" });
      expect(kit.db.calls).toHaveLength(0);
      expect(kit.db.tables.banners[0]?.image_url).toBe("old");
    });
  });

  test("맞는 행이 없으면 404", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    const r = await call("PATCH", "faqs", "zz", { values: { question: "q" } });
    expect(r.status).toBe(404);
  });

  test("보기 권한만 있으면 403", async () => {
    seedAdmin(kit.state, "view", "faqs");
    kit.db.tables.faqs = [{ id: "f1" }];
    const r = await call("PATCH", "faqs", "f1", { values: { question: "q" } });
    expect(r.status).toBe(403);
    expect(kit.db.calls).toHaveLength(0);
  });

  test("읽기 전용 섹션은 400", async () => {
    seedAdmin(kit.state, "edit", "refundRequests");
    kit.db.tables.refund_requests = [{ id: "r1" }];
    const r = await call("PATCH", "refundRequests", "r1", { values: {} });
    expect(r.status).toBe(400);
  });

  test("sort_order 이동은 자기 행을 구간에서 뺀다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [
      { id: "a", sort_order: 1 },
      { id: "b", sort_order: 2 },
      { id: "c", sort_order: 3 },
    ];
    await call("PATCH", "faqs", "a", { values: { sort_order: 2 } });
    const select = kit.db.calls.find(
      (c) => c.op === "select" && c.table === "faqs",
    );
    expect(select?.filters).toContainEqual(["id", "neq", "a"]);
    const sorts = Object.fromEntries(
      (kit.db.tables.faqs ?? []).map((row) => [row.id, row.sort_order]),
    );
    expect(sorts).toEqual({ a: 2, b: 3, c: 4 });
  });

  test("수정 값에 묶음 칸이 없어도 저장 행의 묶음만 민다 (B1)", async () => {
    seedAdmin(kit.state, "edit", "pageContents");
    kit.db.tables.page_contents = [
      { id: "a", menu_group: "회사", sort_order: 1 },
      { id: "b", menu_group: "회사", sort_order: 2 },
      { id: "x", menu_group: "서비스", sort_order: 1 },
      { id: "y", menu_group: "서비스", sort_order: 2 },
    ];
    const r = await call("PATCH", "pageContents", "y", {
      values: { sort_order: 1 },
    });
    expect(r.status).toBe(200);
    expect(
      Object.fromEntries(
        (kit.db.tables.page_contents ?? []).map((row) => [
          row.id,
          row.sort_order,
        ]),
      ),
    ).toEqual({ a: 1, b: 2, x: 2, y: 1 });
  });

  test("모르는 필드는 400, 고정 값은 덮어쓴다", async () => {
    seedAdmin(kit.state, "edit", "winningSuhaengTopicDb");
    kit.db.tables.winning_assessment_knowledge_items = [
      { id: "k1", knowledge_type: "topic_pattern" },
    ];
    const bad = await call("PATCH", "winningSuhaengTopicDb", "k1", {
      values: { oops: 1 },
    });
    expect(bad.status).toBe(400);
    const ok = await call("PATCH", "winningSuhaengTopicDb", "k1", {
      values: { knowledge_type: "verified_resource" },
    });
    expect(ok.body).toMatchObject({ knowledge_type: "topic_pattern" });
  });

  test("23505 는 409", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [{ id: "f1" }];
    kit.db.errors.push({
      table: "faqs",
      op: "update",
      error: {
        code: "23505",
        message: "dup",
        details: "Key (question)=(값) already exists.",
      },
    });
    const r = await call("PATCH", "faqs", "f1", { values: { question: "값" } });
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).not.toContain("(값)");
  });
});

describe("PATCH 는 폼이 만들 수 있는 컬럼만 쓴다", () => {
  test("refundRequests 는 일반 수정이 없다: 메모는 전용 API 만 쓴다(REV-02-1#2.2)", async () => {
    seedAdmin(kit.state, "edit", "refundRequests");
    const row = { id: "q1", status: "requested", amount: 1000 };
    kit.db.tables.refund_requests = [{ ...row }];
    const r = await call("PATCH", "refundRequests", "q1", {
      values: { admin_memo: "메모", amount: 1, order_id: "other" },
    });
    expect(r.status).toBe(400);
    expect(kit.db.tables.refund_requests?.[0]).toEqual(row);
  });

  test("지식 DB 는 embedding, search_text 를 바꿀 수 없다", async () => {
    seedAdmin(kit.state, "edit", "winningSuhaengTopicDb");
    kit.db.tables.winning_assessment_knowledge_items = [
      {
        id: "k1",
        knowledge_type: "topic_pattern",
        title: "old",
        embedding: "[1]",
        search_text: "s",
      },
    ];
    const r = await call("PATCH", "winningSuhaengTopicDb", "k1", {
      values: { title: "new", embedding: "[9]", search_text: "x" },
    });
    expect(r.status).toBe(200);
    expect(kit.db.tables.winning_assessment_knowledge_items?.[0]).toMatchObject(
      { title: "new", embedding: "[1]", search_text: "s" },
    );
  });

  test("테이블에 없는 키는 여전히 400", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [{ id: "f1" }];
    expect(
      (
        await call("PATCH", "faqs", "f1", {
          values: { not_a_column: 1 },
        })
      ).status,
    ).toBe(400);
  });
});

describe("DELETE /api/admin/sections/:key/:id", () => {
  test("지우고 204 를 돌려준다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [{ id: "f1" }, { id: "f2" }];
    const r = await call("DELETE", "faqs", "f1");
    expect(r.status).toBe(204);
    expect(r.body).toBeUndefined();
    expect(kit.db.tables.faqs.map((row) => row.id)).toEqual(["f2"]);
  });

  test("지울 행이 없으면 404 NOT_FOUND(0행 삭제를 204 로 숨기지 않는다)", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    const r = await call("DELETE", "faqs", "gone");
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
  });

  test("refundRequests 는 삭제할 수 없다(관리자 RLS 에 삭제 정책이 없었다)", async () => {
    seedAdmin(kit.state, "edit", "refundRequests");
    kit.db.tables.refund_requests = [{ id: "q1", status: "requested" }];
    const r = await call("DELETE", "refundRequests", "q1");
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(kit.db.tables.refund_requests).toHaveLength(1);
  });

  test("allowDelete 가 꺼진 섹션은 삭제를 거절한다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [{ id: "f1" }];
    const entry = SECTIONS.faqs;
    entry.allowDelete = false;
    try {
      expect((await call("DELETE", "faqs", "f1")).status).toBe(400);
    } finally {
      entry.allowDelete = true;
    }
    expect(kit.db.tables.faqs).toHaveLength(1);
  });

  test("보기 권한이면 403, 읽기 전용 섹션이면 400", async () => {
    seedAdmin(kit.state, "view", "faqs");
    kit.db.tables.faqs = [{ id: "f1" }];
    expect((await call("DELETE", "faqs", "f1")).status).toBe(403);
    seedAdmin(kit.state, "edit", "refundRequests");
    kit.db.tables.refund_requests = [{ id: "r1" }];
    expect((await call("DELETE", "refundRequests", "r1")).status).toBe(400);
    expect(kit.db.tables.refund_requests).toHaveLength(1);
  });
});

describe("섹션 밖 행은 id 를 알아도 건드릴 수 없다(고정 값, 고정 구분 필터)", () => {
  const topic = { id: "t1", knowledge_type: "topic_pattern", title: "주제" };
  const resource = {
    id: "r1",
    knowledge_type: "verified_resource",
    title: "자료",
  };
  const essay = { id: "e1", category: "essay", title: "논술" };
  const susi = { id: "s1", category: "susi", title: "수시" };

  beforeEach(() => {
    kit.db.tables.winning_assessment_knowledge_items = [
      { ...topic },
      { ...resource },
    ];
    kit.db.tables.admission_posts = [{ ...essay }, { ...susi }];
  });

  test("winningSuhaengTopicDb 로 자료 행을 읽을 수 없다", async () => {
    seedAdmin(kit.state, "view", "winningSuhaengTopicDb");
    expect((await call("GET", "winningSuhaengTopicDb", "r1")).status).toBe(404);
    expect((await call("GET", "winningSuhaengTopicDb", "t1")).status).toBe(200);
  });

  test("winningSuhaengTopicDb 로 자료 행을 고치거나 지울 수 없고 행은 그대로다", async () => {
    seedAdmin(kit.state, "edit", "winningSuhaengTopicDb");
    const patched = await call("PATCH", "winningSuhaengTopicDb", "r1", {
      values: { title: "바꿈" },
    });
    expect(patched.status).toBe(404);
    const deleted = await call("DELETE", "winningSuhaengTopicDb", "r1");
    expect(deleted.status).toBe(404);
    expect(kit.db.tables.winning_assessment_knowledge_items).toEqual([
      topic,
      resource,
    ]);
  });

  test("winningSuhaengResourceDb 는 주제 행을 건드릴 수 없다", async () => {
    seedAdmin(kit.state, "edit", "winningSuhaengResourceDb");
    expect((await call("GET", "winningSuhaengResourceDb", "t1")).status).toBe(
      404,
    );
    expect(
      (
        await call("PATCH", "winningSuhaengResourceDb", "t1", {
          values: { title: "바꿈" },
        })
      ).status,
    ).toBe(404);
    expect(
      (await call("DELETE", "winningSuhaengResourceDb", "t1")).status,
    ).toBe(404);
    expect(kit.db.tables.winning_assessment_knowledge_items?.[0]).toEqual(
      topic,
    );
  });

  test("admissionSusiJungsi 로 논술 행을 읽거나 고치거나 지울 수 없다", async () => {
    seedAdmin(kit.state, "edit", "admissionSusiJungsi");
    expect((await call("GET", "admissionSusiJungsi", "e1")).status).toBe(404);
    expect(
      (
        await call("PATCH", "admissionSusiJungsi", "e1", {
          values: { title: "바꿈", category: "susi" },
        })
      ).status,
    ).toBe(404);
    expect((await call("DELETE", "admissionSusiJungsi", "e1")).status).toBe(
      404,
    );
    expect(kit.db.tables.admission_posts?.[0]).toEqual(essay);
    expect((await call("GET", "admissionSusiJungsi", "s1")).status).toBe(200);
  });
});
