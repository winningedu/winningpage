// 회원 상담 기록 계약: 서버가 검증하는 요청 스키마와 응답 스키마, 상담자 표시 문자열.

import { describe, expect, test } from "vitest";
import {
  CONSULT_CONTENT_MAX,
  consultCreateBody,
  consultItemSchema,
  counselorLabel,
} from "#shared/members/consult.js";

const MENTOR = "5b1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const valid = {
  kind: "visit",
  counselorId: MENTOR,
  status: "done",
  consultedAt: "2026-12-04T03:05:00.000Z",
  content: "  진로 상담  ",
};

describe("consultCreateBody", () => {
  test("다섯 키를 받고 내용 앞뒤 공백을 다듬는다", () => {
    expect(consultCreateBody.parse(valid)).toEqual({
      ...valid,
      content: "진로 상담",
    });
  });

  test("counselorId 가 null 이면 운영팀이다", () => {
    expect(
      consultCreateBody.safeParse({ ...valid, counselorId: null }).success,
    ).toBe(true);
  });

  test.each([
    ["다른 키", { ...valid, createdBy: MENTOR }],
    ["counselorId 없음", { ...valid, counselorId: undefined }],
    ["uuid 아닌 상담자", { ...valid, counselorId: "x" }],
    ["모르는 유형", { ...valid, kind: "phone" }],
    ["모르는 상태", { ...valid, status: "canceled" }],
    ["시간대 없는 일시", { ...valid, consultedAt: "2026-12-04T12:05" }],
    ["오프셋 일시", { ...valid, consultedAt: "2026-12-04T12:05:00+09:00" }],
    ["공백뿐인 내용", { ...valid, content: "   " }],
    ["긴 내용", { ...valid, content: "가".repeat(CONSULT_CONTENT_MAX + 1) }],
    ["NUL 문자", { ...valid, content: "a\u0000b" }],
  ])("%s 은 거부한다", (_label, body) => {
    expect(consultCreateBody.safeParse(body).success).toBe(false);
  });

  test("내용은 3000자까지 받는다", () => {
    expect(
      consultCreateBody.safeParse({
        ...valid,
        content: "가".repeat(CONSULT_CONTENT_MAX),
      }).success,
    ).toBe(true);
  });
});

describe("consultItemSchema", () => {
  test("일시는 ISO Z 만 받는다", () => {
    const item = {
      id: "c-1",
      kind: "online",
      status: "scheduled",
      consultedAt: "2026-12-04T03:05:00.000Z",
      content: "내용",
      counselorName: "운영팀",
    };
    expect(consultItemSchema.safeParse(item).success).toBe(true);
    expect(
      consultItemSchema.safeParse({
        ...item,
        consultedAt: "2026-12-04 03:05:00+00",
      }).success,
    ).toBe(false);
  });
});

describe("counselorLabel", () => {
  test("멘토 이름 뒤에 멘토를 붙인다", () => {
    expect(counselorLabel("정하윤")).toBe("정하윤 멘토");
  });
});
