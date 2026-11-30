// POST /api/signup/email-state: 로그인 없이 check_email_signup_state 를 부른다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "../../_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "../../_lib/hono/root.js";
import { emailState } from "./email-state.js";

const app = createRootApp().route("/api/signup/email-state", emailState);

const post = async (body: unknown, headers: Record<string, string> = {}) => {
  const response = await app.request("/api/signup/email-state", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { response, body: await response.json() };
};

let db: FakeDb;

beforeEach(() => {
  db = createFakeDb({ rpcs: { check_email_signup_state: () => "taken" } });
  state.db = createFakeSupabase(db);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/signup/email-state", () => {
  test("토큰 없이 이메일 그대로 RPC 를 부르고 상태를 돌려준다", async () => {
    const r = await post({ email: "a@example.com" });
    expect(r.response.status).toBe(200);
    expect(r.response.headers.get("cache-control")).toBe("no-store");
    expect(r.body).toEqual({ state: "taken" });
    expect(db.rpcCalls).toEqual([
      { name: "check_email_signup_state", args: { p_email: "a@example.com" } },
    ]);
  });

  test("이메일이 문자열이 아니면 400 VALIDATION_FAILED 이고 RPC 를 부르지 않는다", async () => {
    const r = await post({ email: 3 });
    expect(r.response.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(db.rpcCalls).toEqual([]);
  });

  test("RPC 가 실패하면 500 이다", async () => {
    db.rpcs.check_email_signup_state = () => {
      throw new Error("db down");
    };
    const r = await post({ email: "a@example.com" });
    expect(r.response.status).toBe(500);
  });
});
