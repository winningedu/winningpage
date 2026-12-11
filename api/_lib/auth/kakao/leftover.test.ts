// fn_kakao_signup_leftover 결과 읽기. 모르는 모양이나 오류는 던진다(지워도 된다고 추측하지 않는다).

import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, test } from "vitest";
import { checkSignupLeftover } from "#api/_lib/auth/kakao/leftover.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

let kit: KitState;
let db: SupabaseClient;

beforeEach(() => {
  kit = createKitState();
  db = createFakeAdmin(kit) as unknown as SupabaseClient;
});

describe("checkSignupLeftover", () => {
  test("이메일로 판정 함수를 부르고 결과를 준다", async () => {
    const calls: unknown[] = [];
    kit.rpc.fn_kakao_signup_leftover = (args) => {
      calls.push(args);
      return { data: { outcome: "ok", user_id: "old-1" }, error: null };
    };
    await expect(checkSignupLeftover(db, "sky@example.com")).resolves.toEqual({
      outcome: "ok",
      user_id: "old-1",
    });
    expect(calls).toEqual([{ p_email: "sky@example.com" }]);
  });

  test.each(["refused", "none"])("%s", async (outcome) => {
    kit.rpc.fn_kakao_signup_leftover = () => ({
      data: { outcome },
      error: null,
    });
    await expect(checkSignupLeftover(db, "a@b.c")).resolves.toEqual({
      outcome,
    });
  });

  test("오류나 모르는 모양은 던진다", async () => {
    kit.rpc.fn_kakao_signup_leftover = () => ({
      data: null,
      error: { code: "XX000" },
    });
    await expect(checkSignupLeftover(db, "a@b.c")).rejects.toThrow();
    kit.rpc.fn_kakao_signup_leftover = () => ({
      data: { outcome: "ok" },
      error: null,
    });
    await expect(checkSignupLeftover(db, "a@b.c")).rejects.toThrow();
    kit.rpc.fn_kakao_signup_leftover = () => ({
      data: { outcome: "maybe" },
      error: null,
    });
    await expect(checkSignupLeftover(db, "a@b.c")).rejects.toThrow();
  });
});
