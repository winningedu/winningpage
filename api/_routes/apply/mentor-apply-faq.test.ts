// GET /api/mentor-apply/faq: 멘토 지원 FAQ 와 섹션 카피. 로그인 없이 읽고, 활성 문항만 공지 우선 순서로 준다.

import { beforeEach, describe, expect, test, vi } from "vitest";

interface Call {
  table: string;
  select: string;
  eq: [string, unknown][];
  order: [string, boolean][];
}

const kit = vi.hoisted(() => ({
  calls: [] as unknown[],
  rows: {} as Record<string, unknown[]>,
  errors: {} as Record<string, unknown>,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    from: (table: string) => {
      const call: Call = { table, select: "", eq: [], order: [] };
      kit.calls.push(call);
      const chain: Record<string, unknown> = {};
      chain.select = (columns: string) => {
        call.select = columns;
        return chain;
      };
      chain.eq = (column: string, value: unknown) => {
        call.eq.push([column, value]);
        return chain;
      };
      chain.order = (column: string, options: { ascending: boolean }) => {
        call.order.push([column, options.ascending]);
        return chain;
      };
      chain.returns = async () => ({
        data: kit.rows[table] ?? [],
        error: kit.errors[table] ?? null,
      });
      return chain;
    },
  }),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { mentorApplyFaq } from "#api/_routes/apply/mentor-apply-faq.js";

const app = createRootApp().route("/api/mentor-apply/faq", mentorApplyFaq);

const get = async () => {
  const res = await app.request("/api/mentor-apply/faq");
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.calls = [];
  kit.rows = {
    mentor_apply_faqs: [{ question: "Q", answer: "A", is_notice: true }],
    mentor_apply_copy: [
      { copy_key: "faq.eyebrow", copy_value: "자주 묻는 질문" },
    ],
  };
  kit.errors = {};
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/mentor-apply/faq", () => {
  test("토큰 없이 문항과 카피를 items, copy 로 돌려준다", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [{ question: "Q", answer: "A", is_notice: true }],
      copy: [{ copy_key: "faq.eyebrow", copy_value: "자주 묻는 질문" }],
    });
  });

  test("anon RLS 와 같은 범위만 읽는다: 활성 문항만, 브라우저가 읽던 열만, 공지 먼저", async () => {
    await get();

    const faq = kit.calls.find(
      (c) => (c as Call).table === "mentor_apply_faqs",
    );
    expect(faq).toMatchObject({
      select: "question, answer, is_notice",
      eq: [["is_active", true]],
      order: [
        ["is_notice", false],
        ["sort_order", true],
        ["created_at", false],
      ],
    });
    const copy = kit.calls.find(
      (c) => (c as Call).table === "mentor_apply_copy",
    );
    expect(copy).toMatchObject({ select: "copy_key, copy_value" });
  });

  test("읽기가 실패하면 500 problem 이다", async () => {
    kit.errors.mentor_apply_faqs = new Error("db down");

    const r = await get();

    expect(r.status).toBe(500);
    expect(r.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(r.body).toMatchObject({
      detail: "멘토 지원 안내를 불러오지 못했습니다.",
    });
  });

  test("POST 는 405 이고 Allow 는 GET, HEAD 다", async () => {
    const res = await app.request("/api/mentor-apply/faq", { method: "POST" });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});
