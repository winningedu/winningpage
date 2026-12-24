// GET /api/admin/sections/:key/export 계약 검증. 한 번에 1000행씩, 호출마다 범위 쿼리 하나.

import { sectionExportSchema } from "@winning/shared/sections/contract.js";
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

const handler = { app, path: "/api/admin/sections/:key/export" };

const get = (query: Record<string, string>) =>
  callRoute(handler, { method: "GET", query: query });

interface Body {
  items: { id: string }[];
  next: number | null;
}

const TOTAL = 43_170;

beforeEach(() => {
  kit.state = createKitState();
  kit.db = createSectionDb({});
});

describe("GET /api/admin/sections/:key/export", () => {
  test("입결 43,170행을 next 로 이어 받으면 44번 호출에 순서대로 다 나온다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = Array.from({ length: TOTAL }, (_, i) => ({
      id: `r${String(i).padStart(6, "0")}`,
      result_year: 2026,
    }));

    const ids: string[] = [];
    const sizes: number[] = [];
    let from: number | null = 0;
    let calls = 0;
    while (from !== null) {
      const r = await get({ key: "admissionResults", from: String(from) });
      expect(r.status).toBe(200);
      const body = r.body as Body;
      sizes.push(body.items.length);
      ids.push(...body.items.map((row) => row.id));
      calls += 1;
      from = body.next;
    }

    expect(calls).toBe(44);
    expect(ids).toHaveLength(TOTAL);
    // result_year 가 같으니 id 내림차순이다
    expect(ids[0]).toBe(`r${String(TOTAL - 1).padStart(6, "0")}`);
    expect(ids.at(-1)).toBe("r000000");
    expect(new Set(ids).size).toBe(TOTAL);
    expect(Math.max(...sizes)).toBe(1000);
    expect(sizes.at(-1)).toBe(170);
    const ranges = kit.db.calls.filter((c) => c.range);
    expect(ranges).toHaveLength(44);
    expect(kit.db.calls).toHaveLength(44);
    expect(ranges[1]?.range).toEqual([1000, 1999]);
  });

  test("from 은 1,000,000 까지만 받는다(넘으면 400, 테이블을 읽지 않는다)", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = [];
    const over = await get({ key: "admissionResults", from: "1000001" });
    expect(over.status).toBe(400);
    expect(kit.db.calls).toHaveLength(0);
    const edge = await get({ key: "admissionResults", from: "1000000" });
    expect(edge.status).toBe(200);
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

  test("정확히 1000행으로 끝나면 다음 호출이 빈 배열과 null 을 준다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = Array.from({ length: 1000 }, (_, i) => ({
      id: `r${i}`,
    }));
    const first = (await get({ key: "admissionResults" })).body as Body;
    expect(first.next).toBe(1000);
    const second = (await get({ key: "admissionResults", from: "1000" }))
      .body as Body;
    expect(second).toEqual({ items: [], next: null });
  });

  test("검색어는 목록과 같은 조건으로 건다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = [];
    await get({ key: "admissionResults", q: "서울(대)" });
    expect(kit.db.calls[0]?.or).toContain("university_name.imatch.");
  });

  test("서버 페이지 섹션이 아니면 400, from 이 음수면 400", async () => {
    seedAdmin(kit.state, "view", "specialHighschool");
    kit.db.tables.special_highschool_cases = [];
    expect((await get({ key: "specialHighschool" })).status).toBe(400);
    seedAdmin(kit.state, "view", "admissionResults");
    expect((await get({ key: "admissionResults", from: "-1" })).status).toBe(
      400,
    );
  });

  test("권한이 없으면 403", async () => {
    seedAdmin(kit.state, "none", "admissionResults");
    kit.db.tables.admission_results = [];
    expect((await get({ key: "admissionResults" })).status).toBe(403);
    expect(kit.db.calls).toHaveLength(0);
  });
});

describe("목록과 같은 조건 (1,001행)", () => {
  // 조건과 감사 기록을 함께 쓰는 서버 페이지 섹션이 아직 없어 입결 항목에 잠시 더한다.
  const entry = SECTIONS.admissionResults as SectionEntry;
  const original = { ...entry };
  beforeEach(() => {
    Object.assign(entry, {
      filterColumn: "main_track",
      knowledgeReview: true,
      masks: {},
    });
  });
  afterEach(() => {
    delete entry.filterColumn;
    delete entry.masks;
    Object.assign(entry, original);
  });

  const call = async (path: "" | "/export", query: Record<string, string>) => {
    const r = await callRoute(
      { app, path: `/api/admin/sections/:key${path}` },
      {
        query: { key: "admissionResults", ...query },
        headers: { "x-time-zone": "Asia/Seoul" },
      },
    );
    expect(r.status).toBe(200);
    return r.body as Body & { total: number };
  };

  test("total, 쪽마다 모은 행, 내보낸 행, 감사 rowCount 합이 같고 목록 열만 읽는다", async () => {
    seedAdmin(kit.state, "download", "admissionResults");
    kit.db.tables.admin_access_logs = [];
    const row = (i: number, values: Record<string, unknown>) => ({
      id: `r${String(i).padStart(5, "0")}`,
      result_year: 2026,
      university_name: "가나대",
      main_track: "인문",
      last_reviewed_at: null,
      ...values,
    });
    kit.db.tables.admission_results = [
      ...Array.from({ length: 1001 }, (_, i) => row(i, {})),
      row(2000, { university_name: "다라대" }),
      row(2001, { main_track: "자연" }),
      row(2002, { last_reviewed_at: "2999-01-01T00:00:00Z" }),
    ];
    const conditions = { q: "가나", filter: "인문", stale: "1", months: "3" };

    const pages: string[] = [];
    let total = 0;
    for (let page = 1; page === 1 || pages.length < total; page += 1) {
      const body = await call("", { ...conditions, page: String(page) });
      total = body.total;
      pages.push(...body.items.map((item) => item.id));
    }

    kit.db.calls.length = 0;
    const exported: string[] = [];
    for (let from: number | null = 0; from !== null; ) {
      const body: Body = await call("/export", {
        ...conditions,
        from: String(from),
      });
      exported.push(...body.items.map((item) => item.id));
      from = body.next;
    }

    expect(total).toBe(1001);
    expect(exported).toEqual(pages);
    expect(new Set(exported).size).toBe(1001);
    const reads = kit.db.calls.filter((c) => c.table === "admission_results");
    expect(reads.map((c) => c.columns)).toEqual(
      reads.map(() => entry.listColumns?.join(",")),
    );
    await vi.waitFor(() =>
      expect(
        (kit.db.tables.admin_access_logs ?? []).reduce(
          (sum, log) => sum + Number(log.row_count),
          0,
        ),
      ).toBe(1001),
    );
  });
});

describe("계약", () => {
  test("내보내기 응답은 계약 스키마를 통과한다", async () => {
    seedAdmin(kit.state, "view", "admissionResults");
    kit.db.tables.admission_results = [{ id: "r1", result_year: 2026 }];

    const r = await get({ key: "admissionResults" });

    expect(sectionExportSchema.parse(r.body)).toEqual({
      items: [{ id: "r1", result_year: 2026 }],
      next: null,
    });
  });
});
