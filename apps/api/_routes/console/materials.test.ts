// /api/console/materials: 컨설턴트가 담당 학생의 자료를 올리고, 보고, 내려받고, 지운다(MTR-004, RPT-001~007).

import { STUDENT_RECORD_NAME_MESSAGE } from "@winning/shared/common/studentRecord.js";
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
  item: "학교",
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
    tables.premium_materials = () => ({
      data: { ...ROW, item: BODY.item },
      error: null,
    });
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
    ["주소 발급", "/upload-url", { fileName: "생기부.pdf" }],
    ["올리기 완료", "", { ...BODY, fileName: "생기부.pdf" }],
  ])(
    "생활기록부 이름은 %s 에서 400 이고 저장소를 부르지 않는다",
    async (_label, path, body) => {
      setup();
      const res = await call(path, { method: "POST", body });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        errors: [{ path: "fileName", message: STUDENT_RECORD_NAME_MESSAGE }],
      });
      expect(storage.calls).toEqual([]);
      expect(fake.rpcCalls.map((rpc) => rpc.name)).not.toContain(
        "fn_premium_add_material",
      );
    },
  );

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

describe("목록, 요약, 학생 찾기, 내려받기, 지우기", () => {
  beforeEach(() => {
    storage.put(BUCKET, { name: PATH });
    tables.premium_materials = (query) => ({
      data: query.calls.some((c) => c.method === "update")
        ? [{ id: ID }]
        : query.calls.some((c) => c.method === "maybeSingle")
          ? ROW
          : [ROW],
      error: null,
    });
  });

  test("목록은 담당 학생 하나로 걸러 읽고 저장 경로와 주소를 싣지 않는다", async () => {
    setup();
    const res = await call("", { query: { studentId: STUDENT } });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(PATH);
    expect((res.body as { items: object[] }).items[0]).not.toHaveProperty(
      "url",
    );
    const [query] = queriesOn(fake, "premium_materials");
    expect(query?.calls).toContainEqual({
      method: "eq",
      args: ["student_id", STUDENT],
    });
  });

  test("요약은 학년도를 안 주면 학생의 지금 학년도로 읽는다", async () => {
    tables.premium_designations = () => ({
      data: { tenant: { school_year: 2026 }, student: { id: STUDENT } },
      error: null,
    });
    tables.premium_rounds = () => ({ data: [], error: null });
    setup();
    const res = await call("/summary", { query: { studentId: STUDENT } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ schoolYear: 2026 });
  });

  test("학생 찾기는 담당 반 학생만 이름으로 DB 에서 찾는다", async () => {
    tables.student_enrollments = () => ({
      data: [{ student_id: STUDENT, grade: "고2", class_id: "c1", number: 3 }],
      error: null,
    });
    tables.classes = () => ({
      data: [
        {
          id: "c1",
          school_year: 2026,
          grade: "고2",
          group_id: null,
          name: "1",
        },
      ],
      error: null,
    });
    tables.class_groups = () => ({ data: [], error: null });
    tables.profiles = () => ({
      data: [{ id: STUDENT, name: "김하늘" }],
      error: null,
      count: 1,
    });
    setup();
    const res = await call("/students", { query: { q: "하늘" } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          id: STUDENT,
          name: "김하늘",
          grade: "고2",
          className: "1",
          number: 3,
        },
      ],
      total: 1,
    });
    const [enrolled] = queriesOn(fake, "student_enrollments");
    expect(enrolled?.calls).toContainEqual({
      method: "in",
      args: ["class_id", ["c1"]],
    });
    const search = queriesOn(fake, "profiles").find((query) =>
      query.calls.some((c) => c.method === "or"),
    );
    expect(search?.calls).toContainEqual({
      method: "in",
      args: ["id", [STUDENT]],
    });
    expect(JSON.stringify(argsOf(search as Query, "or"))).toContain("name.");
  });

  test("내려받기는 600초짜리 주소다", async () => {
    setup();
    const res = await call(`/${ID}/download`);
    expect(res.status).toBe(200);
    expect(storage.calls).toEqual([
      { bucket: BUCKET, op: "createSignedUrl", args: [PATH, 600] },
    ]);
  });

  test("지우기는 숨기고 파일 이름 없이 delete 감사 행을 남긴다", async () => {
    setup();
    const res = await call(`/${ID}`, { method: "DELETE" });
    expect(res.status).toBe(204);
    expect(storage.calls).toEqual([]);
    const [log] = queriesOn(fake, "admin_access_logs");
    const row = argsOf(log as Query, "insert")?.[0];
    expect(row).toMatchObject({
      action: "delete",
      resource_key: "premiumDesignations",
      target_id: STUDENT,
      actor_kind: "teacher",
      meta: { material_id: ID },
    });
    expect(JSON.stringify(row)).not.toContain("pdf");
  });

  test("내려받기는 파일 이름 없이 view 감사 행을 남긴다", async () => {
    setup();
    expect((await call(`/${ID}/download`)).status).toBe(200);
    const [log] = queriesOn(fake, "admin_access_logs");
    const row = argsOf(log as Query, "insert")?.[0];
    expect(row).toMatchObject({
      action: "view",
      resource_key: "premiumDesignations",
      target_id: STUDENT,
      meta: { material_id: ID },
    });
    expect(JSON.stringify(row)).not.toContain("pdf");
  });

  test("감사 기록에 실패하면 주소를 주지 않고 자료를 숨기지도 않는다", async () => {
    tables.admin_access_logs = () => ({
      data: null,
      error: { message: "boom" },
    });
    setup();
    expect((await call(`/${ID}/download`)).status).toBe(500);
    expect((await call(`/${ID}`, { method: "DELETE" })).status).toBe(500);
    expect(storage.calls).toEqual([]);
    expect(
      queriesOn(fake, "premium_materials").some((q) =>
        q.calls.some((c) => c.method === "update"),
      ),
    ).toBe(false);
  });

  test("담당이 아닌 학생의 자료는 목록, 요약, 내려받기, 지우기가 모두 404 다", async () => {
    assigned = false;
    setup();
    const query = { studentId: STUDENT };
    expect((await call("", { query })).status).toBe(404);
    expect((await call("/summary", { query })).status).toBe(404);
    expect((await call(`/${ID}/download`)).status).toBe(404);
    expect((await call(`/${ID}`, { method: "DELETE" })).status).toBe(404);
    expect(storage.calls).toEqual([]);
    expect(
      queriesOn(fake, "premium_materials").some((q) =>
        q.calls.some((c) => c.method === "update"),
      ),
    ).toBe(false);
  });

  test("숨긴 자료는 내려받기와 지우기가 404 다", async () => {
    tables.premium_materials = () => ({ data: null, error: null });
    setup();
    expect((await call(`/${ID}/download`)).status).toBe(404);
    expect((await call(`/${ID}`, { method: "DELETE" })).status).toBe(404);
    expect(storage.calls).toEqual([]);
  });

  test.each([
    ["school_admin", "프리미엄"],
    ["hq_proxy", "프리미엄"],
    ["homeroom", "일반"],
  ])("%s(%s 기관)는 읽기와 지우기도 거절한다", async (kind, product) => {
    actorKind = kind;
    productKind = product;
    setup();
    const query = { studentId: STUDENT };
    expect((await call("", { query })).status).toBe(403);
    expect((await call("/summary", { query })).status).toBe(403);
    expect((await call("/students")).status).toBe(403);
    expect((await call(`/${ID}/download`)).status).toBe(403);
    expect((await call(`/${ID}`, { method: "DELETE" })).status).toBe(403);
    expect(queriesOn(fake, "premium_materials")).toEqual([]);
  });
});

describe("예기치 않은 실패의 문장", () => {
  const BODY_OF_POST = { method: "POST" } as const;
  test.each<[string, Parameters<typeof callRoute>[1], string]>([
    [
      "/upload-url",
      { ...BODY_OF_POST, body: { fileName: "a.pdf" } },
      "올리기 주소를 만들지 못했어요.",
    ],
    ["", { ...BODY_OF_POST, body: BODY }, "자료를 올리지 못했어요."],
    ["", { query: { studentId: STUDENT } }, "자료를 불러오지 못했어요."],
    ["/students", {}, "학생을 찾지 못했어요."],
    [
      "/summary",
      { query: { studentId: STUDENT } },
      "자료 요약을 불러오지 못했어요.",
    ],
    [`/${ID}/download`, {}, "내려받기 주소를 만들지 못했어요."],
    [`/${ID}`, { method: "DELETE" }, "자료를 지우지 못했어요."],
  ])("%s 는 해요체로 알린다", async (path, request, detail) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcs.fn_console_actor = () => ({
      data: null,
      error: { message: "boom" },
    });
    setup();
    const res = await call(path, request);
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ detail });
    log.mockRestore();
  });
});
