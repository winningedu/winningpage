// 브라우저 쓰기를 옮긴 사용자 라우트의 QA 관리자 쓰기 차단.
// 옛 경로는 DB 트리거 trg_qa_admin_write_block(fn_block_qa_admin_write, WC104)가 QA 이면서 관리자인 계정의 쓰기를 막았다.
// 서비스 역할에서는 트리거가 통과시키므로 라우트가 같은 차단(403 QA_ACCOUNT_READ_ONLY)을 쓰기 전에 건다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createRecorder,
  type Respond,
} from "../_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ supabase: null as unknown }));

vi.mock("../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.supabase,
}));

import { app } from "./app.js";

const ME = "11111111-1111-4111-8111-111111111111";
const WRITE_TABLES = ["student_profiles", "activity_records"];

function setup({
  qa,
  role,
  activeAdmin = false,
}: {
  qa: boolean;
  role: string;
  activeAdmin?: boolean;
}) {
  const ok: Respond = () => ({
    data: [{ id: "r1", profile_id: ME }],
    error: null,
  });
  const recorder = createRecorder(
    {
      qa_accounts: () => ({
        data: qa ? { profile_id: ME } : null,
        error: null,
      }),
      profiles: () => ({ data: { role }, error: null }),
      student_profiles: ok,
      activity_records: () => ({
        data: { id: "33333333-3333-4333-8333-333333333333" },
        error: null,
      }),
    },
    {
      fn_is_active_admin: (args) => ({
        data: activeAdmin && args.p_profile_id === ME,
        error: null,
      }),
    },
  );
  kit.supabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: ME } }, error: null }),
    },
    from: recorder.from,
    rpc: recorder.rpc,
  };
  return recorder;
}

const WRITES = [
  {
    name: "PUT /api/student-profile",
    path: "/api/student-profile",
    method: "PUT",
    body: { grade: "고2", semester: 1 },
  },
  {
    name: "POST /api/student-profile/promote",
    path: "/api/student-profile/promote",
    method: "POST",
    body: { grade: 3, semester: 1 },
  },
  {
    name: "POST /api/growth/manual-activity",
    path: "/api/growth/manual-activity",
    method: "POST",
    body: {
      gradeLabel: "고1",
      semester: 2,
      subjectGroup: "통합사회",
      topic: "도시 열섬 현상",
      concept: null,
      method: null,
      result: null,
      limitation: null,
    },
  },
  {
    name: "DELETE /api/growth/manual-activity",
    path: "/api/growth/manual-activity",
    method: "DELETE",
    body: { id: "33333333-3333-4333-8333-333333333333" },
  },
];

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(WRITES)("$name", ({ path, method, body }) => {
  const call = () =>
    callRoute(
      { app, path },
      { method, body, headers: { authorization: "Bearer t" } },
    );
  const wrote = (recorder: ReturnType<typeof setup>) =>
    recorder.queries.some((q) => WRITE_TABLES.includes(q.table));

  test("QA 이면서 관리자면 쓰기 전에 403 QA_ACCOUNT_READ_ONLY 와 같은 문구다", async () => {
    vi.stubEnv("QA_ACCOUNT_GUARD_ENABLED", "true");
    const recorder = setup({ qa: true, role: "admin" });
    const res = await call();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: "QA_ACCOUNT_READ_ONLY",
      detail: "QA 계정이라 이 기능은 작동하지 않아요.",
    });
    expect(wrote(recorder)).toBe(false);
  });

  test("QA 이고 role 은 관리자가 아니어도 활성 admin_members 면 403 이다(fn_is_active_admin)", async () => {
    vi.stubEnv("QA_ACCOUNT_GUARD_ENABLED", "true");
    const recorder = setup({ qa: true, role: "user", activeAdmin: true });
    const res = await call();
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "QA_ACCOUNT_READ_ONLY" });
    expect(wrote(recorder)).toBe(false);
  });

  test("QA 지만 관리자가 아니면 통과한다", async () => {
    vi.stubEnv("QA_ACCOUNT_GUARD_ENABLED", "true");
    const recorder = setup({ qa: true, role: "user" });
    const res = await call();
    expect(res.status).toBeLessThan(300);
    expect(wrote(recorder)).toBe(true);
  });

  test("QA 가 아니면 관리자여도 통과한다", async () => {
    vi.stubEnv("QA_ACCOUNT_GUARD_ENABLED", "true");
    const recorder = setup({ qa: false, role: "admin" });
    expect((await call()).status).toBeLessThan(300);
    expect(wrote(recorder)).toBe(true);
  });

  test("차단 스위치가 꺼져 있으면 QA 관리자도 통과하고 QA 조회도 하지 않는다", async () => {
    vi.stubEnv("QA_ACCOUNT_GUARD_ENABLED", "");
    const recorder = setup({ qa: true, role: "admin" });
    expect((await call()).status).toBeLessThan(300);
    expect(recorder.queries.some((q) => q.table === "qa_accounts")).toBe(false);
  });
});
