// 회원 연락처 가림(A3), 한 줄 열기(A4), 서버 내려받기(A5).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createSectionAdmin,
  type SectionDb,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";
import { MEMBER_ID, seedMembersDb } from "#api/_lib/members/membersTestKit.js";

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

const PARENT_ID = "7d3e4c5d-6f70-4182-8c9d-1e2f3a4b5c6d";
const ORIGINALS = [
  "010-1111-2222",
  "02-333-4444",
  "010-5555-6666",
  "student@example.com",
  "010-7777-8888",
  "parent@example.com",
];

const TABLES = () => ({
  profiles: [
    {
      id: MEMBER_ID,
      name: "가 학생",
      member_type: "student",
      phone: "010-1111-2222",
      landline: "02-333-4444",
      guardian_phone: "010-5555-6666",
      email: "student@example.com",
      tenant_id: null,
      created_at: "2026-03-01T00:00:00Z",
    },
    {
      id: PARENT_ID,
      name: "학부모",
      member_type: "parent",
      phone: "010-7777-8888",
      email: "parent@example.com",
      created_at: "2026-02-01T00:00:00Z",
    },
  ],
  program_access: [],
  parent_child_links: [
    {
      id: "l-1",
      parent_id: PARENT_ID,
      student_id: MEMBER_ID,
      status: "approved",
    },
  ],
  admin_access_logs: [] as Record<string, unknown>[],
});

type Level = "view" | "download" | "edit";

function seed(level: Level) {
  kit.state = createKitState();
  kit.db = seedMembersDb(kit.state, level, TABLES());
}

const call = (
  path: string,
  options: { method?: string; body?: unknown } = {},
) => callRoute({ app, path }, { query: { id: MEMBER_ID }, ...options });

const logs = () => kit.db.tables.admin_access_logs ?? [];

const expectNoOriginals = (body: unknown) => {
  const text = JSON.stringify(body);
  for (const original of ORIGINALS) expect(text).not.toContain(original);
};

beforeEach(() => seed("view"));

describe("회원 목록과 상세의 가림 (A3)", () => {
  test("목록에 원본 연락처와 이메일이 없다", async () => {
    const r = await call("/api/admin/members");
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).toContain("010-****-2222");
    expectNoOriginals(r.body);
  });

  test("상세에 원본 연락처와 이메일이 없다", async () => {
    const r = await call("/api/admin/members/:id");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      phone: "010-****-2222",
      email: "st*****@example.com",
    });
    expectNoOriginals(r.body);
  });

  test("연결된 상대 연락처도 가린다", async () => {
    const r = await call("/api/admin/members/:id/links");
    expect(r.status).toBe(200);
    expectNoOriginals(r.body);
  });

  test("수정 응답에도 원본이 없다", async () => {
    seed("edit");
    const r = await call("/api/admin/members/:id", {
      method: "PATCH",
      body: { member_category: "A" },
    });
    expect(r.status).toBe(200);
    expectNoOriginals(r.body);
  });
});

describe("GET /api/admin/members/:id/contact (A4, REV-01#16.3)", () => {
  test("view 권한이면 원본을 주고 unmask 기록이 번호 없이 1행 남는다", async () => {
    const r = await call("/api/admin/members/:id/contact");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      phone: "010-1111-2222",
      email: "student@example.com",
      landline: "02-333-4444",
      guardian_phone: "010-5555-6666",
      links: [
        {
          linkId: "l-1",
          phone: "010-7777-8888",
          email: "parent@example.com",
        },
      ],
    });
    await vi.waitFor(() => expect(logs()).toHaveLength(1));
    expect(logs()[0]).toMatchObject({
      action: "unmask",
      resource_key: "members",
      target_id: MEMBER_ID,
    });
    expectNoOriginals(logs()[0]);
  });
});

describe("GET /api/admin/members/export (A5, REV-01#18)", () => {
  test("view 권한이면 403 이다", async () => {
    const r = await call("/api/admin/members/export");
    expect(r.status).toBe(403);
    expectNoOriginals(r.body);
  });

  test("download 권한이면 원본을 주고 download 기록을 남긴다", async () => {
    seed("download");
    const r = await call("/api/admin/members/export");
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.body);
    for (const original of ORIGINALS) expect(text).toContain(original);
    await vi.waitFor(() => expect(logs()).toHaveLength(1));
    expect(logs()[0]).toMatchObject({
      action: "download",
      resource_key: "members",
      row_count: 3,
    });
  });

  test("1000명이 넘어도 전부 내려받고 기록의 행 수도 전부다", async () => {
    kit.db = seedMembersDb(kit.state, "download", {
      ...TABLES(),
      profiles: Array.from({ length: 1001 }, (_, i) => ({
        id: `m-${i}`,
        created_at: "2026-02-01T00:00:00Z",
      })),
    });

    const r = await call("/api/admin/members/export");

    // 관리자 본인 프로필까지 1002행이다.
    expect((r.body as { items: unknown[] }).items).toHaveLength(1002);
    await vi.waitFor(() => expect(logs()).toHaveLength(1));
    expect(logs()[0]).toMatchObject({ row_count: 1002 });
  });
});
