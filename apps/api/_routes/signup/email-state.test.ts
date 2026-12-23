// POST /api/signup/email-state: 로그인 없이 check_email_signup_state 를 부른다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import {
  EMAIL_STATE_ERROR,
  EMAIL_STATE_RATE_LIMITED_MESSAGE,
} from "@winning/shared/signup/email-state.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { emailState } from "#api/_routes/signup/email-state.js";

const app = createRootApp().route("/api/signup/email-state", emailState);

const IP = { "x-forwarded-for": "203.0.113.5, 10.0.0.1" };

const post = async (body: unknown, headers: Record<string, string> = IP) => {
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
      {
        name: "fn_take_ip_attempt",
        args: {
          p_scope: "signup_email_state",
          p_ip: "203.0.113.5",
          p_max: 60,
          p_window_seconds: 3600,
        },
      },
      { name: "check_email_signup_state", args: { p_email: "a@example.com" } },
    ]);
  });

  test("IP 를 모르면 400 CLIENT_IP_MISSING 이고 RPC 를 부르지 않는다", async () => {
    const r = await post({ email: "a@example.com" }, {});
    expect(r.response.status).toBe(400);
    expect(r.body).toMatchObject({ code: EMAIL_STATE_ERROR.CLIENT_IP_MISSING });
    expect(db.rpcCalls).toEqual([]);
  });

  test("IP 당 한도(WC109)에 닿으면 429 RATE_LIMITED 이고 상태를 보지 않는다", async () => {
    db.rpcs.fn_take_ip_attempt = () => {
      throw { code: "WC109", message: "ip_attempts_exceeded" };
    };
    const r = await post({ email: "a@example.com" });
    expect(r.response.status).toBe(429);
    expect(r.response.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(r.body).toMatchObject({
      code: EMAIL_STATE_ERROR.RATE_LIMITED,
      detail: EMAIL_STATE_RATE_LIMITED_MESSAGE,
    });
    expect(db.rpcCalls.map((call) => call.name)).toEqual([
      "fn_take_ip_attempt",
    ]);
  });

  test("시도 기록이 다른 이유로 실패하면 500 이다", async () => {
    db.rpcs.fn_take_ip_attempt = () => {
      throw { code: "XX000", message: "boom" };
    };
    const r = await post({ email: "a@example.com" });
    expect(r.response.status).toBe(500);
    expect(db.rpcCalls.map((call) => call.name)).toEqual([
      "fn_take_ip_attempt",
    ]);
  });

  test("이메일이 문자열이 아니면 400 VALIDATION_FAILED 이고 RPC 를 부르지 않는다", async () => {
    const r = await post({ email: 3 });
    expect(r.response.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(db.rpcCalls.map((call) => call.name)).not.toContain(
      "check_email_signup_state",
    );
  });

  test("RPC 가 실패하면 500 이다", async () => {
    db.rpcs.check_email_signup_state = () => {
      throw new Error("db down");
    };
    const r = await post({ email: "a@example.com" });
    expect(r.response.status).toBe(500);
  });
});
