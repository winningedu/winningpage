// GET /api/console/enrollment-requests 계약 검증(W13 승인 대기 목록). 범위는 count 와 같고, 이름은 담임만 그대로 본다.

import { requestsResponseSchema } from "@winning/shared/console/enrollment-requests.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/console/enrollment-requests" };
const get = (query: Record<string, string> = {}) =>
  callRoute(route, { method: "GET", query });

const pending = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenant_id: "tenant-1",
  status: "pending",
  student_id: `s-${id}`,
  from_grade: "고1",
  from_class_id: "c-from",
  from_number: 4,
  to_grade: "고1",
  to_class_id: "c-A",
  to_number: 7,
  created_at: "2026-03-02T01:00:00Z",
  ...over,
});

// 가짜 클라이언트는 정렬하지 않으므로 응답에 쓰는 행은 DB 순서로 돌려준다.
const byDbOrder = (
  rows: Record<string, unknown>[],
  filters: Record<string, unknown>,
) =>
  matchRows(rows, filters).sort((a, b) =>
    `${a.created_at}${a.id}`.localeCompare(`${b.created_at}${b.id}`),
  );

const CHANGES = [
  pending("late", { created_at: "2026-03-03T01:00:00Z" }),
  pending("early", { to_grade: "고2", created_at: "2026-03-01T01:00:00Z" }),
  pending("other-class", {
    to_class_id: "c-Z",
    created_at: "2026-03-02T05:00:00Z",
  }),
  pending("no-target", {
    to_class_id: null,
    to_grade: null,
    to_number: null,
    created_at: "2026-03-02T06:00:00Z",
  }),
  pending("done", { status: "applied" }),
  pending("other-tenant", { tenant_id: "tenant-2" }),
];

// 이름 가림은 사이트가 정한다. 가린 이름을 검증하는 이 파일은 스쿨멘토로 고정한다.
afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.enrollment_changes = (f) => byDbOrder(CHANGES, f);
  kit.state.rows.classes = (f) =>
    matchRows(
      [
        {
          id: "c-from",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고1",
          group_id: "g-1",
          name: "5",
        },
        {
          id: "c-A",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고2",
          group_id: null,
          name: "3",
        },
        {
          id: "c-Z",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고2",
          group_id: null,
          name: "9",
        },
      ],
      f,
    );
  kit.state.rows.class_groups = (f) =>
    matchRows([{ id: "g-1", tenant_id: "tenant-1", name: "A레벨" }], f);
  kit.state.rows.profiles = (f) =>
    matchRows(
      [
        { id: "s-late", name: "김하늘" },
        { id: "s-early", name: "윤하린" },
        { id: "s-other-class", name: "박서준" },
        { id: "s-no-target", name: "이도윤" },
      ],
      f,
    );
});

type Item = { changeId: string; studentName: string };
const ids = (r: { body: unknown }) =>
  (r.body as { items: Item[] }).items.map((i) => i.changeId);

describe("GET /api/console/enrollment-requests", () => {
  test("school admin sees every pending request of the tenant oldest first, names masked, with from and to and the grade-change flag", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(requestsResponseSchema.safeParse(r.body).success).toBe(true);
    expect(ids(r)).toEqual(["early", "other-class", "no-target", "late"]);
    expect(r.body).toMatchObject({ total: 4, page: 1, pageCount: 1 });
    expect((r.body as { items: unknown[] }).items[0]).toEqual({
      changeId: "early",
      studentId: "s-early",
      studentName: "윤*린",
      from: { grade: "고1", groupName: "A레벨", className: "5", number: 4 },
      to: { grade: "고2", groupName: null, className: "3", number: 7 },
      gradeChanges: true,
      createdAt: "2026-03-01T01:00:00Z",
    });
    const noTarget = (r.body as { items: { changeId: string }[] }).items.find(
      (i) => i.changeId === "no-target",
    );
    expect(noTarget).toMatchObject({
      to: { grade: null, groupName: null, className: null, number: null },
    });
  });

  test("same masked names among requests into one class get a trailing star, another class does not", async () => {
    kit.state.rows.enrollment_changes = (f) =>
      byDbOrder(
        [
          ...CHANGES,
          pending("dup", { student_id: "s-dup" }),
          pending("dup-z", { student_id: "s-dup-z", to_class_id: "c-Z" }),
        ],
        f,
      );
    const baseProfiles = kit.state.rows.profiles;
    kit.state.rows.profiles = (f) => [
      ...((baseProfiles?.(f) ?? []) as unknown[]),
      ...matchRows(
        [
          { id: "s-dup", name: "김지늘" },
          { id: "s-dup-z", name: "김가늘" },
        ],
        f,
      ),
    ];

    const all = await get({ pageSize: "10" });

    const name = (id: string) =>
      (all.body as { items: Item[] }).items.find((i) => i.changeId === id)
        ?.studentName;
    expect(name("late")).toBe("김*늘*");
    expect(name("dup")).toBe("김*늘*");
    expect(name("dup-z")).toBe("김*늘");
    // 쪽에 한 줄만 보여도 다른 쪽에 있는 같은 학급의 겹침은 표시된다
    const page = await get({ pageSize: "1", page: "2" });
    expect(ids(page)).toEqual(["dup"]);
    expect((page.body as { items: Item[] }).items[0]?.studentName).toBe(
      "김*늘*",
    );
  });

  test("a homeroom sees only requests into own classes and real names", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-A"],
    });

    const r = await get();

    expect(ids(r)).toEqual(["early", "late"]);
    expect(
      (r.body as { items: Item[] }).items.map((i) => i.studentName),
    ).toEqual(["윤하린", "김하늘"]);
  });

  test("pageSize and page slice the list while total stays the full count", async () => {
    const r = await get({ pageSize: "3", page: "2" });

    expect(ids(r)).toEqual(["late"]);
    expect(r.body).toMatchObject({ total: 4, page: 2, pageCount: 2 });
  });

  test("a request without a target class gets the same name as when every pending request is counted", async () => {
    kit.state.rows.enrollment_changes = (f) =>
      byDbOrder(
        [
          ...CHANGES,
          pending("no-target-2", {
            to_class_id: null,
            created_at: "2026-03-04T01:00:00Z",
          }),
        ],
        f,
      );
    const baseProfiles = kit.state.rows.profiles;
    kit.state.rows.profiles = (f) => [
      ...((baseProfiles?.(f) ?? []) as unknown[]),
      ...matchRows([{ id: "s-no-target-2", name: "이서윤" }], f),
    ];

    const r = await get({ pageSize: "1", page: "3" });

    expect(ids(r)).toEqual(["no-target"]);
    expect((r.body as { items: Item[] }).items[0]?.studentName).toBe("이*윤*");
    expect(kit.state.nullFilters).toContainEqual({
      table: "enrollment_changes",
      method: "is",
      args: ["to_class_id", null],
    });
  });

  test("the DB sorts by created_at then id, counts, and returns only the asked page", async () => {
    await get({ page: "2" });

    const page = kit.state.reads.find(
      (read) => read.table === "enrollment_changes",
    );
    expect(page?.selectOptions).toEqual({ count: "exact" });
    expect(page?.range).toEqual({ from: 50, to: 99 });
    expect(
      kit.state.orders
        .filter((o) => o.table === "enrollment_changes")
        .slice(0, 2)
        .map((o) => o.column),
    ).toEqual(["created_at", "id"]);
  });

  test("1,001 requests made at the same instant come out once each, and names are counted across all of them", async () => {
    const rows = Array.from({ length: 1001 }, (_, i) =>
      pending(`r${String(i).padStart(4, "0")}`),
    );
    kit.state.rows.enrollment_changes = (f) => byDbOrder(rows, f);
    kit.state.rows.profiles = (f) =>
      matchRows(
        rows.map((row, i) => ({
          id: row.student_id,
          name: i === 0 || i === 1000 ? "김하늘" : `이름${i}`,
        })),
        f,
      );

    const seen: Item[] = [];
    for (let page = 1; page <= 21; page += 1) {
      const r = await get({ page: String(page) });
      expect(r.body).toMatchObject({ total: 1001, pageCount: 21 });
      seen.push(...(r.body as { items: Item[] }).items);
    }

    expect(new Set(seen.map((item) => item.changeId)).size).toBe(1001);
    expect(seen).toHaveLength(1001);
    expect(seen[0]?.studentName).toBe("김*늘*");
    expect(seen[1000]?.studentName).toBe("김*늘*");
  });

  test("a page past the end is a 200 with no items and the real total", async () => {
    const r = await get({ page: "9" });

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ total: 4, page: 9, pageCount: 1 });
    expect(ids(r)).toEqual([]);
  });

  test("a malformed page is a 400", async () => {
    expect(await get({ page: "0" })).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_FAILED" },
    });
    expect((await get({ pageSize: "x" })).status).toBe(400);
  });
});
