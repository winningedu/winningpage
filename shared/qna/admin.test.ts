import { describe, expect, test } from "vitest";
import {
  adminAnswerBody,
  adminAssigneeBody,
  adminListQuery,
  adminMemoBody,
  adminRedactBody,
  adminStatusBody,
  adminVersionBody,
} from "#shared/qna/admin.js";

const AT = "2026-12-04 01:00:00.123456+00";
const ok = (
  schema: { safeParse: (v: unknown) => { success: boolean } },
  v: unknown,
) => schema.safeParse(v).success;

describe("관리자 동작 본문은 화면이 받은 updatedAt 을 함께 보낸다", () => {
  test("updatedAt 이 없으면 거절한다", () => {
    expect(ok(adminVersionBody, { updatedAt: AT })).toBe(true);
    expect(ok(adminVersionBody, {})).toBe(false);
    expect(ok(adminAnswerBody, { body: "답변" })).toBe(false);
  });

  test("답변은 1~3000자다", () => {
    expect(ok(adminAnswerBody, { updatedAt: AT, body: "답변" })).toBe(true);
    expect(ok(adminAnswerBody, { updatedAt: AT, body: " " })).toBe(false);
    expect(
      ok(adminAnswerBody, { updatedAt: AT, body: "가".repeat(3001) }),
    ).toBe(false);
  });

  test("상태 선택은 도입 문의 상태 넷만 받는다", () => {
    for (const status of ["received", "consulting", "done", "hold"]) {
      expect(ok(adminStatusBody, { updatedAt: AT, status })).toBe(true);
    }
    expect(ok(adminStatusBody, { updatedAt: AT, status: "answered" })).toBe(
      false,
    );
    expect(ok(adminStatusBody, { updatedAt: AT, status: "waiting" })).toBe(
      false,
    );
  });

  test("메모는 비울 수 있고, 담당자는 uuid 또는 null 이다", () => {
    expect(ok(adminMemoBody, { updatedAt: AT, memo: null })).toBe(true);
    expect(ok(adminMemoBody, { updatedAt: AT, memo: "메모" })).toBe(true);
    expect(ok(adminAssigneeBody, { updatedAt: AT, assigneeId: null })).toBe(
      true,
    );
    expect(ok(adminAssigneeBody, { updatedAt: AT, assigneeId: "x" })).toBe(
      false,
    );
  });

  test("가리기는 가린 제목과 본문을 글 규칙대로 받는다", () => {
    expect(
      ok(adminRedactBody, { updatedAt: AT, title: "제목", body: "***" }),
    ).toBe(true);
    expect(
      ok(adminRedactBody, {
        updatedAt: AT,
        title: "가".repeat(101),
        body: "x",
      }),
    ).toBe(false);
  });
});

describe("adminListQuery", () => {
  test("유형과 상태 필터, 쪽", () => {
    expect(
      adminListQuery.parse({ kind: "usage", status: "answered", page: "3" }),
    ).toEqual({
      kind: "usage",
      status: "answered",
      page: 3,
    });
    expect(ok(adminListQuery, { status: "closed" })).toBe(false);
    expect(ok(adminListQuery, { page: "10000" })).toBe(true);
    expect(ok(adminListQuery, { page: "10001" })).toBe(false);
  });
});
