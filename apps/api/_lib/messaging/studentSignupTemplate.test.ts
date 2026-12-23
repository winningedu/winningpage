// 스쿨멘토 학생 가입 안내(원부 6절, UO_3688). 본문과 버튼은 승인본과 글자 단위로 같아야 한다.

import { describe, expect, test } from "vitest";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";

const T = ALIMTALK_TEMPLATES.studentSignup;
const VARS = { 학생이름: "홍길동", 학교명: "가나중학교" };

describe("studentSignup 템플릿", () => {
  test("본문은 승인 문안에 변수만 채운 것이다", () => {
    expect(T.build(VARS)).toBe(
      [
        "안녕하세요, 스쿨멘토입니다.",
        "",
        "홍길동 학생이 가나중학교 소속으로 스쿨멘토에 가입했습니다.",
        "",
        "가입 시 입력한 학부모 연락처로 안내를 드립니다. 앞으로 목표관리 일간, 주간, 월간 리포트와 기관 공지가 이 번호로 전달됩니다.",
        "",
        "수신을 원하지 않으시면 학생 마이페이지에서 학부모 연락처를 삭제하거나 고객센터로 문의해 주세요.",
      ].join("\n"),
    );
  });

  test("코드 환경변수는 ALIGO_TPL_STUDENT_SIGNUP 이고 대체 문자는 없다", () => {
    expect(T.codeEnv).toBe("ALIGO_TPL_STUDENT_SIGNUP");
    expect(T.smsFallback).toBeUndefined();
  });

  test("버튼은 스쿨멘토 바로가기, 모바일과 PC 모두 https://www.schoolmentor.kr", () => {
    expect(T.button?.(VARS)).toEqual({
      name: "스쿨멘토 바로가기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: "https://www.schoolmentor.kr",
      linkPc: "https://www.schoolmentor.kr",
    });
  });

  test("변수가 비면 던진다", () => {
    expect(() => T.build({ 학생이름: "홍길동", 학교명: "" })).toThrow();
  });
});
