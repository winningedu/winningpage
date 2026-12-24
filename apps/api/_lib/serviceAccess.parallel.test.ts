// hasPaidServiceAccess: program_access 판정과 enrollments 판정은 서로 기다리지 않고 함께 시작한다.
// 결과는 옛 순서대로 본다(program_access 가 열면 그대로 열림, 닫을 때만 enrollments 를 보고, 거부 사유는 program_access 것을 쓴다).

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  hasPaidServiceAccess,
  SERVICE_CONFIGS,
} from "#api/_lib/serviceAccess.js";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function suhaengConfig() {
  const config = SERVICE_CONFIGS.suhaeng;
  if (!config) throw new Error("suhaeng config missing");
  return config;
}

function setup() {
  const started: string[] = [];
  const access = deferred<{ data: unknown; error: unknown }>();
  const enrollment = deferred<{ data: unknown; error: unknown }>();
  const client = {
    rpc: (name: string) => {
      // 기간 판정은 두 읽기보다 먼저 끝난다(기간 밖).
      if (name === "fn_premium_in_period")
        return Promise.resolve({ data: false, error: null });
      started.push(name);
      return access.promise;
    },
    from: (table: string) => {
      started.push(table);
      const chain = {
        select: () => chain,
        eq: () => chain,
        limit: () => enrollment.promise,
      };
      return chain;
    },
  };
  return {
    started,
    access,
    enrollment,
    run: () =>
      hasPaidServiceAccess(
        client as unknown as SupabaseClient,
        "u1",
        suhaengConfig(),
      ),
  };
}

const deniedRows = (reason: string) => ({
  data: [{ allowed: false, program_key: "suhaeng", reason, expires_at: null }],
  error: null,
});
const paidEnrollment = {
  data: [
    {
      category_name: "",
      program_name: "AI 수행평가",
      class_name: "",
      payment_status: "paid",
    },
  ],
  error: null,
};

beforeEach(() => {
  vi.stubEnv("SITE", "winning");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("hasPaidServiceAccess: 두 판정은 함께 시작한다", () => {
  test("program_access 응답을 기다리지 않고 enrollments 조회도 시작한다", async () => {
    const t = setup();
    const result = t.run();

    await vi.waitFor(() =>
      expect(t.started).toEqual(["fn_program_access_state", "enrollments"]),
    );

    t.access.resolve({ data: [{ allowed: true }], error: null });
    t.enrollment.resolve({ data: [], error: null });
    expect(await result).toEqual({ allowed: true, reason: null });
  });

  test("program_access 가 열면 enrollments 가 실패해도 열린 채 끝난다", async () => {
    const t = setup();
    const result = t.run();
    await vi.waitFor(() => expect(t.started).toHaveLength(2));

    t.enrollment.reject(new Error("enrollments down"));
    t.access.resolve({ data: [{ allowed: true }], error: null });

    expect(await result).toEqual({ allowed: true, reason: null });
  });

  test("program_access 가 닫고 enrollments 가 결제로 보면 연다", async () => {
    const t = setup();
    const result = t.run();
    await vi.waitFor(() => expect(t.started).toHaveLength(2));

    t.enrollment.resolve(paidEnrollment);
    t.access.resolve(deniedRows("not_paid"));

    expect(await result).toEqual({ allowed: true, reason: null });
  });

  test("둘 다 닫으면 거부 사유는 program_access 것이다", async () => {
    const t = setup();
    const result = t.run();
    await vi.waitFor(() => expect(t.started).toHaveLength(2));

    t.enrollment.resolve({ data: [], error: null });
    t.access.resolve(deniedRows("period_expired"));

    expect(await result).toEqual({ allowed: false, reason: "period_expired" });
  });

  test("program_access 가 닫았을 때 enrollments 오류는 그대로 던진다", async () => {
    const t = setup();
    const result = t.run();
    const settled = result.then(
      () => "resolved",
      (error: Error) => error.message,
    );
    await vi.waitFor(() => expect(t.started).toHaveLength(2));

    t.access.resolve(deniedRows("not_paid"));
    t.enrollment.resolve({ data: null, error: new Error("enrollments down") });

    expect(await settled).toBe("enrollments down");
  });
});

describe("REV-01#1.9: 오프라인 장부 enrollments 는 화면에서 없어져도 입장 판정이 읽는다", () => {
  test("program_access 에 없는 수강생도 enrollments 의 결제 행으로 연다", async () => {
    const t = setup();
    const result = t.run();
    t.access.resolve(deniedRows("not_paid"));
    t.enrollment.resolve(paidEnrollment);

    expect(await result).toEqual({ allowed: true, reason: null });
    expect(t.started).toContain("enrollments");
  });
});
