// checkSendLimits: 읽기는 함께 시작하고, 판정은 원래 순서(쿨타임, 번호 시간당, 번호 일일, IP 시간당, IP 일일, 전역)로 한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test, vi } from "vitest";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "",
}));

import {
  checkSendLimits,
  getClientIp,
  KAKAO_PROOF_CODE_HASH,
} from "#api/_lib/phoneCode.js";

type Kind = "latest" | "phoneHour" | "phoneDay" | "ipHour" | "ipDay" | "global";

type Reply = { data?: unknown; count?: number; error?: unknown };

/** phone_verifications 읽기를 종류별로 가로채는 가짜. 쿼리가 시작되면(then 호출) started 에 쌓인다. */
function fakeClient(replies: Record<Kind, () => Promise<Reply>>) {
  const started: Kind[] = [];
  /** 시작한 쿼리마다 건 neq 조건(종류:열=값). */
  const excluded: string[] = [];

  function builder() {
    let column: string | null = null;
    let sinceMs = 0;
    let isLatest = false;
    const neqs: string[] = [];
    const self = {
      select: () => self,
      neq: (col: string, value: string) => {
        neqs.push(`${col}=${value}`);
        return self;
      },
      gte: (_col: string, iso: string) => {
        sinceMs = Math.round((Date.now() - Date.parse(iso)) / 1000);
        return self;
      },
      eq: (col: string) => {
        column = col;
        return self;
      },
      order: () => self,
      limit: () => self,
      maybeSingle: () => {
        isLatest = true;
        return self;
      },
      // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더 thenable 모킹
      then: (
        onfulfilled: (value: Reply) => unknown,
        onrejected: (reason: unknown) => unknown,
      ) => {
        const hour = sinceMs <= 3600;
        const kind: Kind = isLatest
          ? "latest"
          : column === "phone"
            ? hour
              ? "phoneHour"
              : "phoneDay"
            : column === "request_ip"
              ? hour
                ? "ipHour"
                : "ipDay"
              : "global";
        started.push(kind);
        for (const neq of neqs) excluded.push(`${kind}:${neq}`);
        return replies[kind]().then(onfulfilled, onrejected);
      },
    };
    return self;
  }

  return {
    started,
    excluded,
    client: { from: () => builder() } as unknown as SupabaseClient,
  };
}

const ok = (count = 0): (() => Promise<Reply>) => {
  return async () => ({ count, data: null, error: null });
};

const base: Record<Kind, () => Promise<Reply>> = {
  latest: ok(),
  phoneHour: ok(),
  phoneDay: ok(),
  ipHour: ok(),
  ipDay: ok(),
  global: ok(),
};

describe("checkSendLimits 읽기 시작", () => {
  test("쿨타임 읽기와 개수 읽기 5개를 어느 것도 기다리지 않고 함께 시작한다", async () => {
    const gate: { release: () => void } = { release: () => {} };
    const blocked = new Promise<void>((resolve) => {
      gate.release = resolve;
    });
    const waiting = async (): Promise<Reply> => {
      await blocked;
      return { count: 0, data: null, error: null };
    };
    const { client, started } = fakeClient({
      latest: waiting,
      phoneHour: waiting,
      phoneDay: waiting,
      ipHour: waiting,
      ipDay: waiting,
      global: waiting,
    });

    const pending = checkSendLimits(client, {
      phone: "01012345678",
      ip: "1.1.1.1",
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(started).toHaveLength(6);
    gate.release();
    expect(await pending).toEqual({ allowed: true });
  });

  test("카카오 가입 증명 행(code_hash kakao)은 쿨타임과 모든 개수에서 뺀다", async () => {
    const { client, excluded } = fakeClient(base);

    await checkSendLimits(client, { phone: "01012345678", ip: "1.1.1.1" });

    expect(excluded.sort()).toEqual(
      ["latest", "phoneHour", "phoneDay", "ipHour", "ipDay", "global"]
        .map((kind) => `${kind}:code_hash=${KAKAO_PROOF_CODE_HASH}`)
        .sort(),
    );
    expect(KAKAO_PROOF_CODE_HASH).toBe("kakao");
  });

  test("IP 를 모르면 IP 읽기 2개는 시작하지 않는다", async () => {
    const { client, started } = fakeClient(base);

    await checkSendLimits(client, { phone: "01012345678", ip: null });

    expect(started).toHaveLength(4);
    expect(started).not.toContain("ipHour");
    expect(started).not.toContain("ipDay");
  });
});

describe("checkSendLimits 판정 순서", () => {
  test("쿨타임이 걸리면 뒤 읽기가 던져도 cooldown 을 돌려준다", async () => {
    const boom = async (): Promise<Reply> => {
      throw new Error("count failed");
    };
    const { client } = fakeClient({
      ...base,
      latest: async () => ({
        data: { created_at: new Date(Date.now() - 10_000).toISOString() },
        error: null,
      }),
      phoneHour: boom,
      global: boom,
    });

    const result = await checkSendLimits(client, {
      phone: "01012345678",
      ip: "1.1.1.1",
    });

    expect(result).toMatchObject({ allowed: false, reason: "cooldown" });
  });

  test("번호 시간당과 일일이 모두 넘으면 시간당이 먼저다", async () => {
    const { client } = fakeClient({
      ...base,
      phoneHour: ok(5),
      phoneDay: ok(10),
    });

    expect(
      await checkSendLimits(client, { phone: "01012345678", ip: "1.1.1.1" }),
    ).toEqual({ allowed: false, reason: "hourly_limit", retryAfter: 3600 });
  });

  test("쿨타임 읽기가 실패하면 다른 결과와 상관없이 던진다", async () => {
    const { client } = fakeClient({
      ...base,
      latest: async () => ({ data: null, error: new Error("latest failed") }),
      phoneHour: ok(99),
    });

    await expect(
      checkSendLimits(client, { phone: "01012345678", ip: "1.1.1.1" }),
    ).rejects.toThrow("latest failed");
  });

  test("IP 일일이 넘으면 ip_daily_limit 이고 전역 읽기 실패는 보지 않는다", async () => {
    const { client } = fakeClient({
      ...base,
      ipDay: ok(30),
      global: async () => {
        throw new Error("global failed");
      },
    });

    expect(
      await checkSendLimits(client, { phone: "01012345678", ip: "1.1.1.1" }),
    ).toEqual({ allowed: false, reason: "ip_daily_limit", retryAfter: 86400 });
  });
});

describe("getClientIp 는 x-vercel-forwarded-for, x-forwarded-for, 소켓 주소 순으로 본다", () => {
  test("Vercel 헤더가 있으면 x-forwarded-for 보다 먼저 쓴다", () => {
    expect(
      getClientIp({
        headers: {
          "x-vercel-forwarded-for": "203.0.113.1",
          "x-forwarded-for": "198.51.100.9, 10.0.0.1",
        },
        socket: { remoteAddress: "127.0.0.1" },
      }),
    ).toBe("203.0.113.1");
  });

  test("Vercel 헤더가 여러 값이면 첫 값이다", () => {
    expect(
      getClientIp({
        headers: { "x-vercel-forwarded-for": " 203.0.113.1 , 10.0.0.2" },
      }),
    ).toBe("203.0.113.1");
  });

  test("Vercel 헤더가 없거나 비면 x-forwarded-for 의 첫 값이다", () => {
    expect(
      getClientIp({
        headers: {
          "x-vercel-forwarded-for": " ",
          "x-forwarded-for": "198.51.100.9, 10.0.0.1",
        },
      }),
    ).toBe("198.51.100.9");
  });

  test("두 헤더가 모두 없으면 소켓 주소이고, 그것도 없으면 null 이다(로컬, dev 도 막지 않는다)", () => {
    expect(
      getClientIp({ headers: {}, socket: { remoteAddress: "127.0.0.1" } }),
    ).toBe("127.0.0.1");
    expect(getClientIp({ headers: {} })).toBeNull();
  });
});
