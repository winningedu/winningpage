// /api/premium/materials: 학생과 계약 학부모의 자료함. 읽기와 내려받기만 있다(RPT-001~003, RPT-005).

import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeStorage } from "#api/_lib/admin-uploads/storageTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ userId: "", admin: null as unknown }));

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () => ({
    userId: state.userId,
    user: { id: state.userId },
    token: "t",
  }),
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.admin,
}));

import { app } from "#api/_routes/app.js";

const BASE = "/api/premium/materials";
const BUCKET = "premium-materials";
const STUDENT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PARENT = "33333333-3333-4333-8333-333333333333";
const MINE = "55555555-5555-4555-8555-555555555555";
const LATER = "44444444-4444-4444-8444-444444444444";
const HIDDEN = "77777777-7777-4777-8777-777777777777";
const THEIRS = "88888888-8888-4888-8888-888888888888";
const EARLY = "2026-03-01T00:00:00.000Z";
const LATE = "2026-05-01T00:00:00.000Z";

const material = (over: Record<string, unknown>) => ({
  id: MINE,
  student_id: STUDENT,
  kind: "정기",
  item: "내신결과 상담",
  round_id: "round-1",
  round: { round: 1 },
  file_name: "결과.pdf",
  storage_path: `${STUDENT}/a.pdf`,
  size_bytes: 8,
  format: "pdf",
  created_at: EARLY,
  hidden_at: null,
  ...over,
});

let db: FakeDb;
let storage: ReturnType<typeof createFakeStorage>;
let consent: (args: Record<string, unknown>) => boolean;
let inPeriod: boolean;

beforeEach(() => {
  consent = () => true;
  inPeriod = true;
  storage = createFakeStorage();
  storage.put(BUCKET, { name: `${STUDENT}/a.pdf` });
  const designation = (student: string, parent: string | null) => ({
    student_id: student,
    contract_parent_id: parent,
    tenant_id: "t1",
    start_date: "2026-01-02",
    time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
    released_at: null,
    tenant: { school_year: 2026 },
    // 가짜는 임베드의 or 거름을 행에 건다.
    is_active: true,
  });
  db = createFakeDb({
    tables: {
      profiles: [
        { id: STUDENT, member_type: "student", tenant_id: "t1" },
        { id: OTHER, member_type: "student", tenant_id: "t1" },
        { id: PARENT, member_type: "parent", tenant_id: null },
      ],
      premium_designations: [
        designation(STUDENT, PARENT),
        designation(OTHER, null),
      ],
      parent_child_links: [
        { parent_id: PARENT, student_id: STUDENT, status: "approved" },
        { parent_id: PARENT, student_id: OTHER, status: "approved" },
      ],
      premium_materials: [
        material({ id: LATER, created_at: LATE }),
        material({}),
        material({ id: HIDDEN, hidden_at: LATE }),
        material({ id: THEIRS, student_id: OTHER }),
      ],
      premium_rounds: [
        {
          id: "round-1",
          student_id: STUDENT,
          school_year: 2026,
          item: "내신결과 상담",
          round: 1,
          status: "등록",
          materials: [{ count: 2 }],
          latest: [{ created_at: LATE }],
        },
      ],
    },
    rpcs: {
      fn_premium_in_period: () => inPeriod,
      fn_local_date: () => "2026-12-01",
      fn_premium_parent_can_view: (args) => consent(args),
    },
  });
  state.admin = Object.assign(createFakeSupabase(db), {
    storage: storage.storage,
  });
  state.userId = STUDENT;
});

const get = (path: string, query: Record<string, string> = {}) =>
  callRoute({ app, path: `${BASE}${path}` }, { query });
const idsOf = (res: { body: unknown }) =>
  (res.body as { items: { id: string }[] }).items.map((item) => item.id);
const round1 = (res: { body: unknown }) =>
  (res.body as { items: { item: string; rounds: object[] }[] }).items.find(
    (item) => item.item === "내신결과 상담",
  )?.rounds[0];

describe("학생", () => {
  test("자기 자료만 보고 숨긴 자료와 저장 경로는 없다", async () => {
    const res = await get("");
    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual([LATER, MINE]);
    expect(JSON.stringify(res.body)).not.toContain("a.pdf");
  });

  test("요약을 읽는다", async () => {
    const res = await get("/summary");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ schoolYear: 2026 });
    expect(round1(res)).toMatchObject({ materialCount: 2 });
  });

  test("자기 자료는 600초짜리 첨부 주소로 내려받는다", async () => {
    const res = await get(`/${MINE}/download`);
    expect(res.status).toBe(200);
    expect(storage.calls).toEqual([
      {
        bucket: BUCKET,
        op: "createSignedUrl",
        args: [`${STUDENT}/a.pdf`, 600],
      },
    ]);
  });

  test("다른 학생의 자료와 숨긴 자료는 404 다", async () => {
    expect((await get(`/${THEIRS}/download`)).status).toBe(404);
    expect((await get(`/${HIDDEN}/download`)).status).toBe(404);
    expect((await get("", { studentId: OTHER })).status).toBe(404);
    expect(storage.calls).toEqual([]);
  });

  test("이용 기간이 끝나면 접근 판정에서 403 이다", async () => {
    inPeriod = false;
    expect((await get("")).status).toBe(403);
    expect((await get(`/${MINE}/download`)).status).toBe(403);
  });
});

describe("계약 학부모", () => {
  beforeEach(() => {
    state.userId = PARENT;
  });

  test("동의가 있으면 목록을 보고 내려받는다", async () => {
    const res = await get("", { studentId: STUDENT });
    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual([LATER, MINE]);
    expect((await get(`/${MINE}/download`)).status).toBe(200);
    expect(db.rpcCalls).toContainEqual({
      name: "fn_premium_parent_can_view",
      args: {
        p_parent: PARENT,
        p_student: STUDENT,
        p_from: EARLY,
        p_to: EARLY,
      },
    });
  });

  test("동의가 없으면 빈 목록이 아니라 403 이다", async () => {
    consent = () => false;
    const query = { studentId: STUDENT };
    expect((await get("", query)).status).toBe(403);
    expect((await get("/summary", query)).status).toBe(403);
    expect((await get(`/${MINE}/download`)).status).toBe(403);
    expect(storage.calls).toEqual([]);
  });

  test("볼 수 없는 때에 만든 자료는 목록과 요약 수에서 빠지고 내려받기는 403 이다", async () => {
    consent = (args) => args.p_from !== EARLY;
    const query = { studentId: STUDENT };
    expect(idsOf(await get("", query))).toEqual([LATER]);
    expect(round1(await get("/summary", query))).toMatchObject({
      materialCount: 1,
      lastUploadedAt: LATE,
    });
    expect((await get(`/${MINE}/download`)).status).toBe(403);
  });

  test("계약 자녀가 아닌 학생의 자료는 404 다", async () => {
    expect((await get("", { studentId: OTHER })).status).toBe(404);
    expect((await get(`/${THEIRS}/download`)).status).toBe(404);
  });
});
