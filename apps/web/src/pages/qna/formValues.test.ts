import { describe, expect, test } from "vitest";
import {
  emptyValues,
  FIELD_ERROR,
  mimeOf,
  toCreateBody,
  validate,
} from "@/pages/qna/formValues";
import type { QnaFormValues } from "@/pages/qna/types";

const A1 = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

const USAGE: QnaFormValues = {
  ...emptyValues(),
  kind: "usage",
  title: "  영수증 재발급  ",
  body: "다시 받고 싶어요.\n",
  attachments: [{ id: A1, name: "a.png", byteSize: 1, pending: true }],
};

describe("qna 입력 검증", () => {
  test("빈 글은 유형, 제목, 내용 오류를 낸다", () => {
    expect(validate(emptyValues())).toEqual({
      kind: FIELD_ERROR.kind,
      title: FIELD_ERROR.title,
      body: FIELD_ERROR.body,
    });
  });

  test("도입 문의는 기관 칸 네 개를 모두 확인하고 예상 인원은 1 이상 숫자만 받는다", () => {
    const values: QnaFormValues = {
      ...USAGE,
      kind: "intro",
      intro: { orgName: " ", orgType: "", contactName: "", expectedUsers: "0" },
    };
    expect(validate(values)).toEqual({
      "intro.orgName": FIELD_ERROR["intro.orgName"],
      "intro.orgType": FIELD_ERROR["intro.orgType"],
      "intro.contactName": FIELD_ERROR["intro.contactName"],
      "intro.expectedUsers": FIELD_ERROR["intro.expectedUsers"],
    });
  });

  test("이용 문의는 기관 칸을 보지 않는다", () => {
    expect(validate(USAGE)).toEqual({});
  });
});

describe("qna 보낼 본문", () => {
  test("이용 문의는 intro 가 null 이고 첨부 id 만 보낸다", () => {
    expect(toCreateBody(USAGE)).toEqual({
      kind: "usage",
      title: "영수증 재발급",
      body: "다시 받고 싶어요.\n",
      isSecret: true,
      intro: null,
      attachmentIds: [A1],
    });
  });

  test("도입 문의는 기관 칸을 계약 모양(예상 인원은 숫자)으로 보낸다", () => {
    const body = toCreateBody({
      ...USAGE,
      kind: "intro",
      intro: {
        orgName: " 위닝고 ",
        orgType: "school",
        contactName: "김담당",
        expectedUsers: "120",
      },
    });
    expect(body.intro).toEqual({
      orgName: "위닝고",
      orgType: "school",
      contactName: "김담당",
      expectedUsers: 120,
    });
  });
});

// 형식이 빈 파일(일부 안드로이드 선택기)은 확장자로 형식을 채운다(검토 10 N15).
describe("qna 첨부 형식", () => {
  test.each([
    ["사진.JPG", "", "image/jpeg"],
    ["사진.jpeg", "", "image/jpeg"],
    ["캡처.png", "", "image/png"],
    ["소개.pdf", "", "application/pdf"],
    ["캡처.png", "image/png", "image/png"],
    ["움짤.gif", "image/gif", "image/gif"],
    ["이름없음", "", ""],
  ])("%s (%s) 의 형식은 %s", (name, type, expected) => {
    expect(mimeOf(new File(["x"], name, { type }))).toBe(expected);
  });
});
