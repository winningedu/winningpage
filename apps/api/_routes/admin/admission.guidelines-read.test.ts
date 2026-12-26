// GET /api/admin/admission/guidelines/count, /rows 계약 검증. 목록이 쪽으로 나뉘어도 건수와 엑셀 왕복은 전체를 본다.

import {
  GUIDELINES_PAGE_SIZE,
  guidelinesCountSchema,
  guidelinesRowsSchema,
} from "@winning/shared/admission/contract.js";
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

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createSectionAdmin(kit.state, kit.db),
}));

import { app } from "#api/_routes/app.js";

const get = (name: "count" | "rows", query: Record<string, string> = {}) =>
  callRoute(
    { app, path: `/api/admin/admission/guidelines/${name}` },
    { method: "GET", query },
  );

beforeEach(() => {
  kit.state = createKitState();
  kit.db = createSectionDb({});
  seedAdmin(kit.state, "view", "admissionGuidelines");
  kit.db.tables.admission_university_resources = Array.from(
    { length: 45 },
    (_, i) => ({
      id: `r${String(i + 1).padStart(2, "0")}`,
      university_name: "가나대",
      admission_year: i < 30 ? 2027 : 2026,
    }),
  );
});

describe("GET /api/admin/admission/guidelines/count", () => {
  test("전체와 연도별 건수를 센다", async () => {
    const all = await get("count");
    expect(guidelinesCountSchema.parse(all.body).total).toBe(45);
    expect((await get("count", { year: "2026" })).body).toEqual({ total: 15 });
  });

  test("권한이 없으면 403", async () => {
    seedAdmin(kit.state, "none", "admissionGuidelines");
    expect((await get("count")).status).toBe(403);
  });
});

describe("GET /api/admin/admission/guidelines/rows", () => {
  test("모든 열을 한 덩어리씩 겹치지 않게 읽는다", async () => {
    const ids: unknown[] = [];
    for (let offset = 0; offset < 45; offset += GUIDELINES_PAGE_SIZE) {
      const r = await get("rows", { offset: String(offset) });
      ids.push(...guidelinesRowsSchema.parse(r.body).items.map((x) => x.id));
    }
    expect([ids.length, new Set(ids).size]).toEqual([45, 45]);
    expect(kit.db.calls.at(-1)?.columns).toBe("*");
  });

  test("권한이 없으면 403", async () => {
    seedAdmin(kit.state, "none", "admissionGuidelines");
    expect((await get("rows")).status).toBe(403);
  });
});
