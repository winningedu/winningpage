// GET, POST /api/admin/sections/:key 계약 검증.

import { sectionListSchema } from "@winning/shared/sections/contract.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  SECTIONS,
  type SectionEntry,
} from "#api/_lib/admin-sections/registry.js";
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

const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    ...createSectionAdmin(kit.state, kit.db),
    storage: kit.fake.storage,
  }),
}));

import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/sections/:key" };

const get = (query: Record<string, string>) =>
  callRoute(handler, { method: "GET", query: query });

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `r${String(i + 1).padStart(2, "0")}`,
    result_year: 2026,
    university_name: `대학${i + 1}`,
  }));

// 필터, 미검토, 숫자 검색 열을 쓰는 서버 페이지 섹션이 아직 없어 입결 항목에 잠시 더한다.
const entry = SECTIONS.admissionResults as SectionEntry;
const originalEntry = { ...entry };
const useEntry = (patch: Partial<SectionEntry>) => Object.assign(entry, patch);
afterEach(() => {
  vi.useRealTimers();
  for (const key of Object.keys(entry) as (keyof SectionEntry)[]) {
    if (!(key in originalEntry)) delete entry[key];
  }
  Object.assign(entry, originalEntry);
});

beforeEach(() => {
  kit.state = createKitState();
  kit.db = createSectionDb({});
  kit.fake = createFakeStorage();
});

describe("GET /api/admin/sections/:key", () => {
  const staleTotal = async (query: Record<string, string>, zone?: string) => {
    const r = await callRoute(handler, {
      method: "GET",
      query: { key: "admissionResults", stale: "1", ...query },
      headers: zone ? { "x-time-zone": zone } : {},
    });
    return r.status === 200 ? (r.body as { total: number }).total : r.body;
  };
  const reviewed = (...values: (string | null)[]) =>
    values.map((last_reviewed_at, i) => ({
      ...rows(values.length)[i],
      last_reviewed_at,
    }));

  test("미검토는 months 개월 전보다 오래됐거나 검토 기록이 없는 행만 센다", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T03:00Z") });
    seedAdmin(kit.state, "view", "admissionResults");
    useEntry({ knowledgeReview: true });
    kit.db.tables.admission_results = reviewed(
      null,
      "2026-08-01T00:00:00Z",
      "2026-05-01T00:00:00Z",
      "2025-11-01T00:00:00Z",
      "2026-12-01T00:00:00Z",
    );

    expect(await staleTotal({ months: "3" }, "Asia/Seoul")).toBe(4);
    expect(await staleTotal({}, "Asia/Seoul")).toBe(3);
    expect(await staleTotal({ months: "6" }, "Asia/Seoul")).toBe(3);
    expect(await staleTotal({ months: "12" }, "Asia/Seoul")).toBe(2);
    expect(await staleTotal({ months: "5" }, "Asia/Seoul")).toMatchObject({
      code: "VALIDATION_FAILED",
    });
  });

  test("미검토 기준 시각은 보는 사람의 시간대에서 그 날의 시작이다(월말)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-05-31T15:30Z") });
    seedAdmin(kit.state, "view", "admissionResults");
    useEntry({ knowledgeReview: true });
    kit.db.tables.admission_results = reviewed("2026-02-28T10:00:00Z");

    // 서울은 6월 1일이라 3월 1일 0시, LA 는 5월 31일이라 2월 28일 0시가 기준이다.
    expect(await staleTotal({ months: "3" }, "Asia/Seoul")).toBe(1);
    expect(await staleTotal({ months: "3" }, "America/Los_Angeles")).toBe(0);
    expect(await staleTotal({ months: "3" })).toMatchObject({
      code: "TIME_ZONE_REQUIRED",
    });
  });

  test("검색어와 미검토는 둘 다 만족하는 행만 나온다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    useEntry({ knowledgeReview: true });
    kit.db.tables.admission_results = reviewed(
      null,
      null,
      "2999-01-01T00:00:00Z",
    ).map((row, i) => ({ ...row, university_name: i === 1 ? "나" : "가" }));

    expect(await staleTotal({ q: "가" }, "Asia/Seoul")).toBe(1);
  });

  test("검토 주기를 쓰지 않는 섹션은 stale 을 무시하고 시간대도 요구하지 않는다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = reviewed("2999-01-01T00:00:00Z");

    expect(await staleTotal({})).toBe(1);
  });

  const searchYears = async (q: string) => {
    const r = await get({ key: "admissionResults", q });
    return (r.body as { items: { result_year: number }[] }).items.map(
      (row) => row.result_year,
    );
  };
  const yearRows = () =>
    [
      { university_name: "가", result_year: 2025 },
      { university_name: "2025학교", result_year: 2024 },
      { university_name: "나", result_year: 2023 },
    ].map((values, i) => ({ ...rows(3)[i], ...values }));

  test("숫자 검색 열은 숫자 검색어를 eq 로 찾고 글자 열과 또는으로 묶는다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    useEntry({ numberSearchColumns: { result_year: "smallint" } });
    kit.db.tables.admission_results = yearRows();

    expect(await searchYears("2025")).toEqual([2025, 2024]);
    expect(await searchYears("가")).toEqual([2025]);
    // smallint 열에 32767 을 넘는 값을 걸면 DB 가 범위 오류를 낸다.
    await searchYears("99999");
    expect(kit.db.calls.at(-1)?.or).not.toContain("result_year");
    await searchYears("32767");
    expect(kit.db.calls.at(-1)?.or).toContain("result_year.eq.32767");
  });

  test("숫자 열만 찾는 섹션은 숫자가 아니거나 범위를 넘는 검색어에 0건이다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    useEntry({
      searchColumns: [],
      numberSearchColumns: { result_year: "smallint" },
    });
    kit.db.tables.admission_results = yearRows();

    expect(await searchYears("2025")).toEqual([2025]);
    expect(await searchYears("가")).toEqual([]);
    expect(await searchYears("2025년")).toEqual([]);
    expect(await searchYears("2147483648")).toEqual([]);
    expect(await searchYears("")).toHaveLength(3);
  });

  test("filter 는 필터 열을 적은 섹션만 eq 로 건다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = rows(5).map((row, i) => ({
      ...row,
      main_track: i < 2 ? "인문" : "자연",
    }));

    const ignored = await get({ key: "admissionResults", filter: "인문" });
    expect((ignored.body as { total: number }).total).toBe(5);

    useEntry({ filterColumn: "main_track" });
    const filtered = await get({ key: "admissionResults", filter: "인문" });
    expect((filtered.body as { total: number }).total).toBe(2);
  });

  test("서버 페이지 섹션은 한 쪽 20행씩 읽어 45행이 한 번씩 나온다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = rows(45);

    const ids: string[] = [];
    for (const page of ["1", "2", "3"]) {
      const r = await get({ key: "admissionResults", page, q: "대학" });
      const body = r.body as { items: { id: string }[]; total: number };
      expect(body.total).toBe(45);
      ids.push(...body.items.map((row) => row.id));
    }

    expect(ids).toHaveLength(45);
    expect(new Set(ids).size).toBe(45);
    const call = kit.db.calls.find((c) => c.table === "admission_results");
    expect(call?.range).toEqual([0, 19]);
    expect(call?.count).toBe(true);
    expect(call?.columns).toBe(
      SECTIONS.admissionResults.listColumns?.join(","),
    );
    expect(call?.columns).toContain("id,");
    expect(call?.or).toContain("university_name.imatch.");
  });

  test("끝을 넘은 쪽은 200, 빈 items, 실제 total", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = rows(45);

    const r = await get({ key: "admissionResults", page: "9" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [], total: 45 });
  });

  test("서버 페이지가 아닌 섹션은 모든 행을 주고 page, q 는 무시한다", async () => {
    seedAdmin(kit.state, "view", "refundRequests");
    kit.db.tables.admin_refund_request_entries = Array.from(
      { length: 13 },
      (_, i) => ({ id: `n${i}` }),
    );

    const r = await get({ key: "refundRequests", page: "3", q: "x" });

    const body = r.body as { items: unknown[]; total: number };
    expect(body.items).toHaveLength(13);
    expect(body.total).toBe(13);
    const call = kit.db.calls[0];
    expect(call?.range).toBeUndefined();
    expect(call?.or).toBeUndefined();
  });

  test("고정 구분과 고정 값 필터가 걸린다", async () => {
    seedAdmin(kit.state, "view", "admissionSusiJungsi");
    kit.db.tables.admission_posts = [
      { id: "a", category: "susi", sort_order: 1 },
      { id: "b", category: "etc", sort_order: 2 },
    ];
    const susi = await get({ key: "admissionSusiJungsi" });
    expect(
      (susi.body as { items: { id: string }[] }).items.map((x) => x.id),
    ).toEqual(["a"]);

    seedAdmin(kit.state, "view", "winningSuhaengTopicDb");
    kit.db.tables.winning_assessment_knowledge_items = [
      { id: "t", knowledge_type: "topic_pattern" },
      { id: "v", knowledge_type: "verified_resource" },
    ];
    const topic = await get({ key: "winningSuhaengTopicDb" });
    expect(
      (topic.body as { items: { id: string }[] }).items.map((x) => x.id),
    ).toEqual(["t"]);
  });

  test("모르는 섹션 키는 권한을 보기 전에 400 VALIDATION_FAILED", async () => {
    seedAdmin(kit.state, "none", "x");
    const r = await get({ key: "nope" });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("긴 q 는 400 이 아니라 앞 25자로 찾는다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = [];
    const r = await get({ key: "admissionResults", q: "a".repeat(101) });
    expect(r.status).toBe(200);
    const or = kit.db.calls[0]?.or;
    expect(or).toContain("a".repeat(25));
    expect(or).not.toContain("a".repeat(26));
  });

  test("page 가 1 보다 작으면 400", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = [];
    const r = await get({ key: "admissionResults", page: "0" });
    expect(r.status).toBe(400);
  });

  test("메뉴 권한이 없으면 403 이고 테이블을 읽지 않는다", async () => {
    seedAdmin(kit.state, "none", "notices");
    kit.db.tables.notices = [];
    const r = await get({ key: "notices" });
    expect(r.status).toBe(403);
    expect(kit.db.calls).toHaveLength(0);
  });
});

const post = (key: string, body: unknown) =>
  callRoute(handler, { method: "POST", query: { key }, body: body });

describe("POST /api/admin/sections/:key", () => {
  test("등록하면 201 과 저장된 행을 돌려주고 보호 컬럼과 목록 전용 키는 뗀다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];

    const r = await post("faqs", {
      values: { id: "evil", created_at: "t", question: "q", answer: "a" },
    });

    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ question: "q", answer: "a" });
    const insert = kit.db.calls.find((c) => c.op === "insert");
    expect(insert?.values).toEqual({ question: "q", answer: "a" });
  });

  test("PATCH 의 content_json 에 든 다른 사이트 이미지는 복사하고 이 사이트 URL 을 저장한다", async () => {
    seedAdmin(kit.state, "edit", "galleries");
    kit.db.tables.galleries = [{ id: "g1", title: "t" }];
    outbound.fetch.mockResolvedValue(
      new Response("png", { headers: { "content-type": "image/png" } }),
    );
    const url =
      "https://abcdefghij0123456789.supabase.co/storage/v1/object/public/banners/column-body/u1-a.png";

    const rowHandler = { app, path: "/api/admin/sections/:key/:id" };

    const r = await callRoute(rowHandler, {
      method: "PATCH",
      query: { key: "galleries", id: "g1" },
      body: {
        values: { content_json: [{ type: "image", props: { url } }] },
      },
    });

    expect(r.status).toBe(200);
    const update = kit.db.calls.find((c) => c.op === "update");
    expect(update?.values).toEqual({
      content_json: [
        {
          type: "image",
          props: {
            url: expect.stringMatching(
              /^https:\/\/storage\.test\/storage\/v1\/object\/public\/banners\/column-body\/[0-9a-f-]{36}\.png$/,
            ),
          },
        },
      ],
    });
    expect(
      (kit.fake as ReturnType<typeof createFakeStorage>).names("banners"),
    ).toEqual([expect.stringMatching(/^column-body\/[0-9a-f-]{36}\.png$/)]);
  });

  describe("임시 업로드", () => {
    const UUID = "123e4567-e89b-12d3-a456-426614174000";
    const NAME = `${UUID}.image_url.hero.png`;
    const tmpUrl = (name: string) =>
      `https://storage.test/storage/v1/object/sign/admin-uploads-tmp/${name}?token=t`;
    const fake = () => kit.fake as ReturnType<typeof createFakeStorage>;

    test("임시 URL 을 banners 로 옮기고 공개 URL 을 저장한다", async () => {
      kit.fake = createFakeStorage({ "admin-uploads-tmp": [NAME] });
      seedAdmin(kit.state, "edit", "banners");
      kit.db.tables.banners = [];

      const r = await post("banners", {
        values: { title: "t", image_url: tmpUrl(NAME) },
      });

      const publicUrl = `https://storage.test/storage/v1/object/public/banners/landing/hero/${UUID}-hero.png`;
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ image_url: publicUrl });
      const insert = kit.db.calls.find((c) => c.op === "insert");
      expect(insert?.values).toEqual({ title: "t", image_url: publicUrl });
      expect(fake().names("banners")).toEqual([
        `landing/hero/${UUID}-hero.png`,
      ]);
    });

    test("임시 파일이 사라졌으면 409 UPLOAD_EXPIRED 이고 DB 를 건드리지 않는다", async () => {
      seedAdmin(kit.state, "edit", "banners");
      kit.db.tables.banners = [{ id: "b1", sort_order: 1 }];

      const r = await post("banners", {
        values: { sort_order: 1, image_url: tmpUrl(NAME) },
      });

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({
        code: "UPLOAD_EXPIRED",
        detail: "올린 파일이 만료됐어요. 파일을 다시 올려 주세요.",
      });
      expect(kit.db.calls).toHaveLength(0);
    });

    test("이 섹션 업로드 필드가 아닌 필드의 임시 파일은 400 이다", async () => {
      kit.fake = createFakeStorage({
        "admin-uploads-tmp": [`${UUID}.logo_url.x.png`],
      });
      seedAdmin(kit.state, "edit", "banners");
      kit.db.tables.banners = [];
      const r = await post("banners", {
        values: { image_url: tmpUrl(`${UUID}.logo_url.x.png`) },
      });
      expect(r.status).toBe(400);
      expect(kit.db.calls).toHaveLength(0);
    });

    test("임시 URL 이 없는 저장은 스토리지를 부르지 않는다", async () => {
      seedAdmin(kit.state, "edit", "faqs");
      kit.db.tables.faqs = [];
      await post("faqs", { values: { question: "q" } });
      expect(fake().calls).toHaveLength(0);
    });
  });

  test("보기 권한만 있으면 403 이고 쓰지 않는다", async () => {
    seedAdmin(kit.state, "view", "faqs");
    kit.db.tables.faqs = [];
    const r = await post("faqs", { values: { question: "q" } });
    expect(r.status).toBe(403);
    expect(kit.db.calls).toHaveLength(0);
  });

  test("모르는 필드는 400 이고 키 목록을 돌려준다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    const r = await post("faqs", {
      values: { question: "q", typo: 1, nope: 2 },
    });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "VALIDATION_FAILED",
      errors: [{ path: "values.typo" }, { path: "values.nope" }],
    });
    expect(kit.db.calls).toHaveLength(0);
  });

  test("values 가 없거나 객체가 아니면 400", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    expect((await post("faqs", {})).status).toBe(400);
    expect((await post("faqs", { values: [1] })).status).toBe(400);
  });

  test("고정 값은 덮어쓰고 고정 구분은 목록 안이어야 한다", async () => {
    seedAdmin(kit.state, "edit", "winningSuhaengTopicDb");
    kit.db.tables.winning_assessment_knowledge_items = [];
    const topic = await post("winningSuhaengTopicDb", {
      values: { knowledge_type: "verified_resource", content: "c" },
    });
    expect(topic.status).toBe(201);
    expect(topic.body).toMatchObject({ knowledge_type: "topic_pattern" });

    seedAdmin(kit.state, "edit", "admissionSusiJungsi");
    kit.db.tables.admission_posts = [];
    const bad = await post("admissionSusiJungsi", {
      values: { category: "etc" },
    });
    expect(bad.status).toBe(400);
    const good = await post("admissionSusiJungsi", {
      values: { category: "jungsi" },
    });
    expect(good.status).toBe(201);
  });

  test("allowCreate 가 꺼진 섹션은 등록을 거절한다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    const entry = SECTIONS.faqs;
    entry.allowCreate = false;
    try {
      expect((await post("faqs", { values: { question: "q" } })).status).toBe(
        400,
      );
    } finally {
      entry.allowCreate = true;
    }
    expect(kit.db.tables.faqs).toHaveLength(0);
  });

  test("등록 불가, 읽기 전용 섹션은 400", async () => {
    seedAdmin(kit.state, "edit", "premiumConsults");
    kit.db.tables.premium_consult_requests = [];
    expect((await post("premiumConsults", { values: {} })).status).toBe(400);
    seedAdmin(kit.state, "edit", "refundRequests");
    kit.db.tables.refund_requests = [];
    expect((await post("refundRequests", { values: {} })).status).toBe(400);
    expect(kit.db.calls).toHaveLength(0);
  });

  test("view_count 는 편집 필드가 없는 섹션에서는 떼고 있는 섹션에서는 남긴다", async () => {
    seedAdmin(kit.state, "edit", "notices");
    kit.db.tables.notices = [];
    await post("notices", { values: { title: "a", view_count: 9 } });
    expect(kit.db.calls.find((c) => c.op === "insert")?.values).toEqual({
      title: "a",
      view_count: 9,
    });

    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    // faqs 에는 view_count 컬럼이 없으니 떼지 않으면 400 이 된다
    const r = await post("faqs", { values: { question: "q", view_count: 9 } });
    expect(r.status).toBe(201);
  });

  test("sort_order 를 지정하면 그 구간을 먼저 민 뒤 저장한다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [
      { id: "a", sort_order: 1 },
      { id: "b", sort_order: 2 },
      { id: "c", sort_order: 4 },
    ];
    await post("faqs", { values: { question: "q", sort_order: 1 } });
    const ops = kit.db.calls
      .filter((c) => c.op === "update" || c.op === "insert")
      .map((c) => [c.op, c.values]);
    expect(ops).toEqual([
      ["update", { sort_order: 3 }],
      ["update", { sort_order: 2 }],
      ["insert", { question: "q", sort_order: 1 }],
    ]);
  });

  test("sortScope 섹션은 저장한 행과 같은 묶음만 민다 (B1)", async () => {
    seedAdmin(kit.state, "edit", "pageContents");
    kit.db.tables.page_contents = [
      { id: "a", menu_group: "회사", sort_order: 1 },
      { id: "b", menu_group: "회사", sort_order: 2 },
      { id: "x", menu_group: "서비스", sort_order: 1 },
      { id: "y", menu_group: "서비스", sort_order: 2 },
    ];
    const r = await post("pageContents", {
      values: { menu_group: "회사", sort_order: 1 },
    });
    expect(r.status).toBe(201);
    const { id } = r.body as { id: string };
    expect(
      Object.fromEntries(
        (kit.db.tables.page_contents ?? []).map((row) => [
          row.id,
          row.sort_order,
        ]),
      ),
    ).toEqual({ a: 2, b: 3, x: 1, y: 2, [id]: 1 });
  });

  test("sortScope 섹션은 저장이 실패하면 아무 행도 밀지 않는다 (B1)", async () => {
    seedAdmin(kit.state, "edit", "pageContents");
    kit.db.tables.page_contents = [
      { id: "a", menu_group: "회사", sort_order: 1 },
      { id: "b", menu_group: "회사", sort_order: 2 },
      { id: "x", menu_group: "서비스", sort_order: 1 },
      { id: "y", menu_group: "서비스", sort_order: 2 },
    ];
    kit.db.errors.push({
      table: "page_contents",
      op: "insert",
      error: { code: "23505", details: "Key (slug)=(x) already exists." },
    });
    const r = await post("pageContents", {
      values: { menu_group: "회사", sort_order: 1 },
    });
    expect(r.status).toBe(409);
    expect(kit.db.calls.filter((c) => c.op === "update")).toEqual([]);
  });

  test("23505 는 409 와 컬럼 이름만 돌려주고 값은 새지 않는다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    kit.db.errors.push({
      table: "faqs",
      op: "insert",
      error: {
        code: "23505",
        message: "duplicate key value violates unique constraint",
        details: "Key (question)=(비밀질문) already exists.",
      },
    });
    const r = await post("faqs", { values: { question: "비밀질문" } });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      code: "DB_UNIQUE_VIOLATION",
      columns: ["question"],
    });
    expect(JSON.stringify(r.body)).not.toContain("비밀질문");
  });

  test("매핑에 없는 DB 오류는 500 이고 원문을 싣지 않는다", async () => {
    seedAdmin(kit.state, "edit", "faqs");
    kit.db.tables.faqs = [];
    kit.db.errors.push({
      table: "faqs",
      op: "insert",
      error: { code: "42703", message: "column secret_col does not exist" },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await post("faqs", { values: { question: "q" } });
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("secret_col");
  });
});

describe("계약", () => {
  test("목록 응답은 계약 스키마를 통과하고 캐시하지 않는다", async () => {
    seedAdmin(kit.state, "view", "faqs");
    kit.db.tables.faqs = [{ id: "f1", question: "q" }];

    const r = await get({ key: "faqs" });

    expect(r.status).toBe(200);
    expect(sectionListSchema.parse(r.body)).toEqual({
      items: [{ id: "f1", question: "q" }],
      total: 1,
    });
    expect(r.headers["cache-control"]).toBe("no-store");
  });
});

describe.each([
  ["specialHighschoolRates", "special_highschool_acceptance_rates"],
  ["acceptanceRates", "admission_acceptance_rates"],
])("GET /api/admin/sections/%s", (key, table) => {
  beforeEach(() => {
    seedAdmin(kit.state, "view", key);
    kit.db.tables[table] = Array.from({ length: 45 }, (_, i) => ({
      id: `r${String(i + 1).padStart(2, "0")}`,
      year: 2000 + i,
      sort_order: 1,
    }));
  });

  test("20행씩 목록 열만 읽는다", async () => {
    const r = await get({ key, page: "3" });
    const body = r.body as { items: unknown[]; total: number };
    expect([body.items.length, body.total]).toEqual([5, 45]);
    expect(kit.db.calls.at(-1)?.columns).toBe(
      "id,year,rate,sort_order,is_active",
    );
  });

  test("연도는 숫자 전체로 찾고, 숫자가 아니면 0건이다", async () => {
    const hit = await get({ key, q: "2003" });
    expect(hit.body).toMatchObject({ total: 1, items: [{ year: 2003 }] });
    const miss = await get({ key, q: "연도" });
    expect(miss.body).toMatchObject({ total: 0, items: [] });
  });
});

describe("GET /api/admin/sections/:key, 게시판과 입시 섹션", () => {
  interface Board {
    key: string;
    table: string;
    /** 목록이 읽는 열 */
    columns: string;
    search: string[];
    /** 검색하지 않는 열 */
    other: string;
    /** 목록에 나오려면 행마다 있어야 하는 고정 값 */
    fixed?: Record<string, string>;
  }
  const BOARDS: Board[] = [
    {
      key: "winningBaseData",
      table: "winning_base_data",
      columns: "id,data_type,title,source,is_active,content,memo,sort_order",
      search: ["title"],
      other: "content",
    },
    {
      key: "winningDbInputs",
      table: "winning_db_inputs",
      columns: "id,input_type,title,memo,raw_data,created_at",
      search: ["title"],
      other: "parsed_data",
    },
    {
      key: "winningSuhaengTopicDb",
      table: "winning_assessment_knowledge_items",
      columns:
        "id,is_active,grade,subject,career_field,title,content,source,source_link,memo,created_at,last_reviewed_at",
      search: ["grade", "subject", "career_field", "title"],
      other: "content",
      fixed: { knowledge_type: "topic_pattern" },
    },
    {
      key: "winningSuhaengResourceDb",
      table: "winning_assessment_knowledge_items",
      columns:
        "id,is_active,grade,subject,career_field,title,content,source,source_link,memo,created_at,last_reviewed_at",
      search: [
        "grade",
        "subject",
        "career_field",
        "title",
        "keywords",
        "source",
      ],
      other: "content",
      fixed: { knowledge_type: "verified_resource" },
    },
    {
      key: "notices",
      table: "notices",
      columns:
        "id,title,category,is_pinned,image_urls,attachments,is_active,created_at,view_count",
      search: ["title"],
      other: "content",
    },
    {
      key: "companyNews",
      table: "company_news",
      columns:
        "id,title,category,is_pinned,image_urls,attachments,is_active,created_at,view_count",
      search: ["title"],
      other: "content",
    },
    {
      key: "galleries",
      table: "galleries",
      columns:
        "id,title,image_urls,content,category,is_featured,is_active,created_at,view_count",
      search: ["title"],
      other: "content",
    },
    {
      key: "columnCategories",
      table: "column_categories",
      columns: "id,label,sort_order,is_active",
      search: ["label"],
      other: "slug",
    },
    {
      key: "faqs",
      table: "faqs",
      columns: "id,category,question,answer,is_active",
      search: ["question"],
      other: "answer",
    },
    {
      key: "mentorApplyFaqs",
      table: "mentor_apply_faqs",
      columns: "id,sort_order,question,answer,is_active,is_notice",
      search: ["question"],
      other: "answer",
    },
    {
      key: "mentorApplyCopy",
      table: "mentor_apply_copy",
      columns: "id,label,copy_value,copy_key",
      search: ["label", "copy_value", "copy_key"],
      other: "note",
    },
    {
      key: "learningDiagnosisV2SurveyCopy",
      table: "learning_diagnosis_v2_survey_copy",
      columns: "id,label,copy_value,copy_key",
      search: ["label", "copy_value", "copy_key"],
      other: "note",
    },
    {
      key: "specialHighschool",
      table: "special_highschool_cases",
      columns:
        "id,school_type,school_name,year,student_name,result_label,middle_school,sort_order,is_active",
      search: ["school_name", "student_name"],
      other: "middle_school",
    },
    {
      key: "admissionCaseLogos",
      table: "admission_case_logos",
      columns:
        "id,logo_url,name,display_height_rem,opacity,row_no,sort_order,is_active",
      search: ["name"],
      other: "logo_url",
    },
    {
      key: "admissionUniversities",
      table: "admission_universities",
      columns: "id,region,name,special_group,sort_order,is_active",
      search: ["region", "name"],
      other: "special_group",
    },
    {
      key: "trendingDepartments",
      table: "trending_departments",
      columns:
        "id,logo_url,university_name,department_name,sort_order,is_active",
      search: ["university_name", "department_name"],
      other: "university_key",
    },
    {
      key: "admissionSusiJungsi",
      table: "admission_posts",
      columns:
        "id,category,title,content,is_pinned,show_on_home,image_urls,attachments,is_active,created_at",
      search: ["title"],
      other: "content",
      fixed: { category: "susi" },
    },
  ];
  const list = async (key: string, query: Record<string, string> = {}) => {
    const r = await get({ key, ...query });
    return r.body as { items: { id: string }[]; total: number };
  };

  test.each(BOARDS)(
    "$key 는 정렬 값이 모두 같은 45행을 20행씩 목록 열만 읽는다",
    async ({ key, table, columns, fixed }) => {
      seedAdmin(kit.state, "view", key);
      kit.db.tables[table] = Array.from({ length: 45 }, (_, i) => ({
        id: `r${String(i + 1).padStart(2, "0")}`,
        is_pinned: false,
        sort_order: 1,
        created_at: "2026-01-01T00:00:00Z",
        ...fixed,
      }));

      const pages = [];
      for (const page of ["1", "2", "3"]) {
        pages.push(await list(key, { page }));
      }

      expect(pages.map((body) => body.items.length)).toEqual([20, 20, 5]);
      expect(pages.map((body) => body.total)).toEqual([45, 45, 45]);
      const ids = pages.flatMap((body) => body.items.map((row) => row.id));
      expect(new Set(ids).size).toBe(45);
      expect(kit.db.calls.at(-1)?.columns).toBe(columns);
    },
  );

  test.each(BOARDS)(
    "$key 검색은 검색 열만 찾는다",
    async ({ key, table, search, other, fixed }) => {
      seedAdmin(kit.state, "view", key);
      kit.db.tables[table] = [...search, other].map((column) => ({
        id: column,
        [column]: "찾는말",
        ...fixed,
      }));

      const { items } = await list(key, { q: "찾는" });

      expect(items.map((row) => row.id).sort()).toEqual([...search].sort());
    },
  );

  test.each(["ㄱㄴㄷㅅㅇㅈ", "ㄳ"])(
    "winningSuhaengResourceDb 의 25자 검색(%s) 요청 URL 은 25,000자를 넘지 않는다",
    async (sample) => {
      seedAdmin(kit.state, "view", "winningSuhaengResourceDb");

      kit.db.tables.winning_assessment_knowledge_items = [];

      await list("winningSuhaengResourceDb", {
        q: sample.repeat(25).slice(0, 25),
      });

      const call = kit.db.calls.find((c) => c.or);
      const url = new URL(
        "https://x.supabase.co/rest/v1/winning_assessment_knowledge_items",
      );
      url.searchParams.set("select", String(call?.columns));
      url.searchParams.set("or", `(${call?.or})`);
      expect(call?.or).toContain("source");
      // 게이트웨이는 약 25,300자부터 400 이고(2026-12-24 dev 실측), keywordOr 는 조건을 20,000자로 막는다.
      expect(url.href.length).toBeLessThan(25_000);
    },
  );

  test.each(["winningSuhaengTopicDb", "winningSuhaengResourceDb"])(
    "%s 의 미검토만은 3, 6, 12개월마다 건수가 맞다",
    async (key) => {
      vi.useFakeTimers({
        toFake: ["Date"],
        now: new Date("2026-12-24T03:00Z"),
      });
      seedAdmin(kit.state, "view", key);
      kit.db.tables.winning_assessment_knowledge_items = [
        null,
        "2026-08-01T00:00:00Z",
        "2026-05-01T00:00:00Z",
        "2025-11-01T00:00:00Z",
        "2026-12-01T00:00:00Z",
      ].map((last_reviewed_at, i) => ({
        id: `k${i}`,
        knowledge_type:
          key === "winningSuhaengTopicDb"
            ? "topic_pattern"
            : "verified_resource",
        last_reviewed_at,
      }));

      const totals = [];
      for (const months of ["3", "6", "12"]) {
        const r = await callRoute(handler, {
          method: "GET",
          query: { key, stale: "1", months },
          headers: { "x-time-zone": "Asia/Seoul" },
        });
        totals.push((r.body as { total: number }).total);
      }

      expect(totals).toEqual([4, 3, 2]);
    },
  );
});
