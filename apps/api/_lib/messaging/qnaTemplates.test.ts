// 온라인문의 답변 알림톡과 상담 접수 담당자 알림톡. 본문은 docs/알림톡-템플릿-원부.md 2절 "9~12" 승인 문안과 글자 단위로 같아야 한다.

import { afterEach, describe, expect, test, vi } from "vitest";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("qnaAnswered", () => {
  const T = ALIMTALK_TEMPLATES.qnaAnswered;
  const vars = {
    고객명: "김하늘",
    문의제목: "수강 문의",
    답변일시: "2026년 12월 1일 오후 3:05",
  };

  test("코드 환경변수, 제목, 비공개 변수, 대체 문자 없음", () => {
    expect(T.codeEnv).toBe("ALIGO_TPL_QNA_ANSWERED");
    expect(T.subject).toBe("문의 답변 안내");
    expect(T.secretVars).toEqual(["고객명", "문의제목"]);
    expect(T.smsFallback).toBeUndefined();
  });

  test("위닝 본문", () => {
    vi.stubEnv("SITE", "winning");
    expect(T.build(vars)).toBe(
      "안녕하세요, 김하늘님.\n위닝에듀에 남기신 문의에 답변이 등록되었습니다.\n\n■ 문의 제목: 수강 문의\n■ 답변 일시: 2026년 12월 1일 오후 3:05\n\n아래 버튼을 눌러 답변을 확인해 주세요.",
    );
  });

  test("스쿨멘토는 브랜드만 바뀐다", () => {
    vi.stubEnv("SITE", "schoolmentor");
    expect(T.build(vars).split("\n")[1]).toBe(
      "스쿨멘토에 남기신 문의에 답변이 등록되었습니다.",
    );
  });

  test.each([
    ["위닝", "winning", "https://www.winningedu.com"],
    ["스쿨멘토", "schoolmentor", "https://www.schoolmentor.kr"],
  ])("%s 버튼은 온라인문의로 간다", (_name, site, www) => {
    vi.stubEnv("SITE", site);
    expect(T.button?.(vars)).toEqual({
      name: "답변 확인하기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${www}/online-inquiry`,
      linkPc: `${www}/online-inquiry`,
    });
  });

  test("변수가 비면 던진다", () => {
    for (const key of Object.keys(vars)) {
      expect(() => T.build({ ...vars, [key]: "" })).toThrow();
    }
  });
});

describe("consultReceived", () => {
  const T = ALIMTALK_TEMPLATES.consultReceived;
  const vars = {
    접수경로: "온라인문의 도입 문의",
    신청자명: "김상담",
    접수일시: "2026년 12월 1일 오후 3:05",
  };

  test("코드 환경변수, 제목, 비공개 변수, 대체 문자 없음", () => {
    expect(T.codeEnv).toBe("ALIGO_TPL_CONSULT_RECEIVED");
    expect(T.subject).toBe("문의 접수 안내");
    expect(T.secretVars).toEqual(["신청자명"]);
    expect(T.smsFallback).toBeUndefined();
  });

  test("위닝 본문", () => {
    vi.stubEnv("SITE", "winning");
    expect(T.build(vars)).toBe(
      "위닝에듀에 새 문의가 접수되었습니다.\n\n■ 접수 경로: 온라인문의 도입 문의\n■ 신청자: 김상담\n■ 접수 일시: 2026년 12월 1일 오후 3:05\n\n관리자 화면에서 내용을 확인해 주세요.",
    );
  });

  test("스쿨멘토는 브랜드만 바뀐다", () => {
    vi.stubEnv("SITE", "schoolmentor");
    expect(T.build(vars).split("\n")[0]).toBe(
      "스쿨멘토에 새 문의가 접수되었습니다.",
    );
  });

  test.each([
    ["위닝", "winning", "https://www.winningedu.com"],
    ["스쿨멘토", "schoolmentor", "https://www.schoolmentor.kr"],
  ])("%s 버튼은 관리자 화면으로 간다", (_name, site, www) => {
    vi.stubEnv("SITE", site);
    expect(T.button?.(vars)).toEqual({
      name: "관리자 화면 열기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${www}/admin`,
      linkPc: `${www}/admin`,
    });
  });

  test("변수가 비면 던진다", () => {
    for (const key of Object.keys(vars)) {
      expect(() => T.build({ ...vars, [key]: "" })).toThrow();
    }
  });
});
