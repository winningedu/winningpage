// 잠금 열쇠 해시가 SQL 쪽과 같은지 고정한다. 값은 scripts/b2b-login-attempts.spec.sql 의
// "계정 해시는 Node sha256 과 같다", "쌍 해시는 Node 의 0xff || 계정 해시 || IP 와 같다" 단언과 같은 상수다.
// 둘 중 한쪽만 바뀌면 이 테스트나 SQL 스펙이 깨진다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test } from "vitest";
import {
  attemptLogin,
  hashParam,
  pairHashParam,
} from "#api/_lib/auth/login.js";

describe("잠금 열쇠 해시", () => {
  test("계정 해시는 SQL 스펙의 상수와 같다", () => {
    expect(hashParam("trig@example.com")).toBe(
      "\\xa517c51e3ced871e012721d6e019f006bcd39d478b8189b87243f1a8e19100f6",
    );
  });

  test("쌍 해시는 SQL 스펙의 상수와 같다", () => {
    expect(pairHashParam("trig@example.com", "10.3.0.1")).toBe(
      "\\x1a8ac0a2f7043b905cfe7b66907e63134370803ced35fcff5846d2534068cccb",
    );
  });
});

describe("attemptLogin 성공 경로", () => {
  test("fn_login_lock_end 와 교사 행 읽기를 함께 시작하고, 잠금 해제는 성공 경로마다 부른다", async () => {
    const events: string[] = [];
    let releaseEnd: () => void = () => {};
    const endGate = new Promise<void>((resolve) => {
      releaseEnd = resolve;
    });
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: () => {
        events.push("teacher-read-started");
        return Promise.resolve({
          data: { must_change_password: true },
          error: null,
        });
      },
    };
    const admin = {
      from: () => chain,
      rpc: (name: string) => {
        if (name === "fn_login_resolve_email") {
          return Promise.resolve({ data: "t@example.com", error: null });
        }
        if (name === "fn_login_lock_begin") {
          return Promise.resolve({
            data: [
              {
                outcome: "proceed",
                attempt_no: 1,
                account_attempt_no: 1,
                retry_after_s: 0,
              },
            ],
            error: null,
          });
        }
        events.push("end-started");
        return endGate.then(() => ({ data: null, error: null }));
      },
    } as unknown as SupabaseClient;

    const pending = attemptLogin(admin, {
      identifier: "t01",
      password: "pw",
      ip: null,
      signIn: async () => ({
        data: {
          user: { id: "u1" },
          session: { access_token: "at", refresh_token: "rt", expires_at: 1 },
        },
        error: null,
      }),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["end-started", "teacher-read-started"]);

    releaseEnd();
    await expect(pending).resolves.toMatchObject({
      ok: true,
      userId: "u1",
      mustChangePassword: true,
      isTeacher: true,
    });
  });
});
