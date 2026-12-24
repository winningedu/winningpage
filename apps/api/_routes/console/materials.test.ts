// /api/console/materials: 컨설턴트가 담당 학생의 자료를 올리고, 보고, 내려받고, 지운다(MTR-004, RPT-001~007).

import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeStorage } from "#api/_lib/admin-uploads/storageTestKit.js";
import {
  argsOf,
  callRoute,
  createAdminFake,
  type Query,
  queriesOn,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const BASE = "/api/console/materials";
const TMP = "admin-uploads-tmp";
const BUCKET = "premium-materials";
const STUDENT = "11111111-1111-4111-8111-111111111111";
const ID = "55555555-5555-4555-8555-555555555555";
const UUID = "44444444-4444-4444-8444-444444444444";
const NAME = `${UUID}.admin1.report.pdf`;
const PATH = `${STUDENT}/${UUID}.pdf`;
const BODY = {
  studentId: STUDENT,
  kind: "안내문",
  item: "수시면접",
  roundId: null,
  fileName: "면접 안내.pdf",
  tempName: NAME,
};
const ROW = {
  id: ID,
  kind: "안내문",
  item: "수시면접",
  round_id: null,
  round: null,
  file_name: "면접 안내.pdf",
  size_bytes: 8,
  format: "pdf",
  created_at: "2026-07-01T00:00:00+00:00",
  student_id: STUDENT,
  storage_path: PATH,
};

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let storage: ReturnType<typeof createFakeStorage>;
let fake: ReturnType<typeof createAdminFake>;
let actorKind: string;
let productKind: string;
let assigned: boolean;

function setup() {
  fake = createAdminFake({
    permissions: [],
    tables,
    rpcs: {
      fn_console_actor: () => ({
        data: [
          {
            kind: actorKind,
            tenant_id: "t1",
            teacher_id: "teacher-1",
            class_ids: ["c1"],
            proxy_session_id: actorKind === "hq_proxy" ? "s1" : null,
            must_change_password: false,
          },
        ],
        error: null,
      }),
      fn_premium_is_assigned: () => ({ data: assigned, error: null }),
      ...rpcs,
    },
  });
  kit.admin = Object.assign(fake, { storage: storage.storage });
}

beforeEach(() => {
  actorKind = "homeroom";
  productKind = "프리미엄";
  assigned = true;
  tables = {
    proxy_sessions: () => ({ data: { reason: "roster_proxy" }, error: null }),
    tenants: () => ({
      data: {
        school_year: 2026,
        time_zone: "Asia/Seoul",
        product_kind: productKind,
      },
      error: null,
    }),
  };
  rpcs = {};
  storage = createFakeStorage();
});

const call = (path: string, request: Parameters<typeof callRoute>[1] = {}) =>
  callRoute({ app, path: `${BASE}${path}` }, request);
const upload = () =>
  call("/upload-url", { method: "POST", body: { fileName: "a.pdf" } });
const complete = () => call("", { method: "POST", body: BODY });

describe("올리기", () => {
  beforeEach(() => {
    storage.put(TMP, { name: NAME, body: "%PDF-1.7" });
    tables.premium_materials = () => ({ data: ROW, error: null });
    rpcs.fn_premium_add_material = () => ({
      data: [{ material_id: ID, created: true, notification_ids: ["n1"] }],
      error: null,
    });
  });

  test("담임은 서명 주소를 받고 올린 파일을 담당 학생의 자료로 완료한다", async () => {
    setup();
    const url = await upload();
    expect(url.status).toBe(201);
    expect((url.body as { tempName: string }).tempName).toContain(".admin1.");
    const res = await complete();
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("notification_ids");
    expect(fake.rpcCalls).toContainEqual({
      name: "fn_premium_add_material",
      args: expect.objectContaining({
        p_actor: "admin-1",
        p_student: STUDENT,
        p_storage_path: PATH,
      }),
    });
  });

  test.each([
    ["학교 관리자(담임이 아닌 선생님)", "school_admin", "프리미엄"],
    ["콘솔 대행 중인 본사 관리자", "hq_proxy", "프리미엄"],
    ["본사 행위자", "hq", "프리미엄"],
    ["프리미엄이 아닌 기관의 담임", "homeroom", "일반"],
  ])("%s 는 올릴 수 없다", async (_label, kind, product) => {
    actorKind = kind;
    productKind = product;
    setup();
    expect((await upload()).status).toBe(403);
    expect((await complete()).status).toBe(403);
    expect(storage.calls).toEqual([]);
  });

  test("담당이 아닌 학생의 완료 요청은 404 이고 파일을 옮기지 않는다", async () => {
    assigned = false;
    setup();
    expect((await complete()).status).toBe(404);
    expect(storage.calls).toEqual([]);
    expect(fake.rpcCalls).toContainEqual({
      name: "fn_premium_is_assigned",
      args: { p_consultant: "admin-1", p_student: STUDENT },
    });
  });
});
