// GET /api/diagnosis/student-name: 옛 RLS profiles_select_own 처럼 본인 행의 name 만 읽는다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({
  db: null as unknown,
  viewer: null as null | string,
}));

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () =>
    state.viewer
      ? { userId: state.viewer, user: { id: state.viewer }, token: "t" }
      : null,
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { studentName } from "#api/_routes/diagnosis/student-name.js";

const app = createRootApp().route("/api/diagnosis/student-name", studentName);
const get = async () => {
  const res = await app.request("/api/diagnosis/student-name", {
    headers: { authorization: "Bearer t" },
  });
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  state.viewer = null;
  state.db = createFakeSupabase(
    createFakeDb({
      tables: {
        profiles: [
          { id: "me", name: "김학생" },
          { id: "other", name: "남의이름" },
          { id: "blank", name: "  " },
        ],
      },
    }),
  );
});

describe("GET /api/diagnosis/student-name", () => {
  test("로그인이 없으면 401", async () => {
    expect((await get()).status).toBe(401);
  });

  test("본인 행의 이름만 준다", async () => {
    state.viewer = "me";
    expect(await get()).toEqual({ status: 200, body: { name: "김학생" } });
  });

  test("200 응답은 no-store 다", async () => {
    state.viewer = "me";
    const res = await app.request("/api/diagnosis/student-name", {
      headers: { authorization: "Bearer t" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("프로필 행이 없으면 name null 이다", async () => {
    state.viewer = "ghost";
    expect(await get()).toEqual({ status: 200, body: { name: null } });
  });

  test("공백뿐인 이름은 null 이다", async () => {
    state.viewer = "blank";
    expect((await get()).body).toEqual({ name: null });
  });

  test("POST 는 405", async () => {
    const res = await app.request("/api/diagnosis/student-name", {
      method: "POST",
    });
    expect(res.status).toBe(405);
  });
});
