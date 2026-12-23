// GET /api/signup/profile-status: 토큰 사용자 본인 행의 email, member_type 만 돌려준다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { profileStatus } from "#api/_routes/signup/profile-status.js";

const app = createRootApp().route("/api/signup/profile-status", profileStatus);

const get = async (headers: Record<string, string> = {}, method = "GET") => {
  const response = await app.request("/api/signup/profile-status", {
    method,
    headers,
  });
  return { status: response.status, body: await response.json() };
};
const authed = { authorization: "Bearer good-token" };

function setup(profiles: Record<string, unknown>[]) {
  const supabase = createFakeSupabase(createFakeDb({ tables: { profiles } }));
  Object.assign(supabase.auth, {
    getUser: async (token: string) =>
      token === "good-token"
        ? { data: { user: { id: "me" } }, error: null }
        : { data: { user: null }, error: { message: "bad" } },
  });
  state.db = supabase;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/signup/profile-status", () => {
  test("토큰이 없으면 401 UNAUTHENTICATED", async () => {
    setup([]);
    const r = await get();
    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  test("본인 행의 email, memberType 만 돌려주고 다른 열과 다른 사용자 행은 싣지 않는다", async () => {
    setup([
      {
        id: "other",
        email: "other@example.com",
        member_type: "student",
        phone: "01000000000",
      },
      {
        id: "me",
        email: "me@example.com",
        member_type: "parent",
        phone: "01011112222",
      },
    ]);
    const r = await get(authed);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ email: "me@example.com", memberType: "parent" });
  });

  test("본인 행이 없으면 둘 다 null 이다(다른 사용자 행이 있어도)", async () => {
    setup([{ id: "other", email: "o@example.com", member_type: "student" }]);
    const r = await get(authed);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ email: null, memberType: null });
  });

  test("GET 이 아니면 405 이다", async () => {
    setup([]);
    const r = await get(authed, "POST");
    expect(r.status).toBe(405);
  });
});
