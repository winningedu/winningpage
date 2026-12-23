// 카카오 로그인 연결, 해제 알림톡(카카오 로그인 결정 18, 19). 본문은 copy.md 9-1, 9-2 승인 신청 문안과 글자 단위로 같아야 한다.

import { afterEach, describe, expect, test, vi } from "vitest";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";

const vars = { 고객명: "김하늘", 일시: "2026년 12월 1일 오후 3:05" };

// SMS 바이트(EUC-KR 기준: 한글 2바이트, ASCII 1바이트). 90 을 넘으면 LMS 로 올라간다.
const smsBytes = (text: string) =>
  [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 127 ? 2 : 1), 0);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("kakaoLinked", () => {
  const T = ALIMTALK_TEMPLATES.kakaoLinked;

  test("코드 환경변수, 제목, 버튼 없음", () => {
    expect(T.codeEnv).toBe("ALIGO_TPL_KAKAO_LINKED");
    expect(T.subject).toBe("카카오 로그인이 연결되었습니다");
    expect(T.button).toBeUndefined();
  });

  test("위닝 본문과 대체 문자", () => {
    vi.stubEnv("SITE", "winning");
    expect(T.build(vars)).toBe(
      "안녕하세요, 김하늘님.\n위닝에듀 계정에 카카오 로그인이 연결되었습니다.\n\n■ 연결 일시: 2026년 12월 1일 오후 3:05\n\n이제 카카오로 바로 로그인할 수 있어요.\n\n※ 본인이 연결한 게 아니라면 마이페이지에서 카카오 연결을 해제하고, 비밀번호 찾기로 비밀번호를 다시 설정한 뒤 메뉴의 온라인문의로 알려 주세요.",
    );
    const sms = T.smsFallback?.(vars) ?? "";
    expect(sms).toBe(
      "[위닝에듀] 카카오 로그인이 연결되었습니다. 본인이 아니라면 온라인문의로 알려 주세요.",
    );
    expect(smsBytes(sms)).toBeLessThanOrEqual(90);
  });

  test("스쿨멘토는 브랜드만 바뀐다", () => {
    vi.stubEnv("SITE", "schoolmentor");
    expect(T.build(vars).split("\n")[1]).toBe(
      "스쿨멘토 계정에 카카오 로그인이 연결되었습니다.",
    );
    expect(T.build(vars)).not.toContain("위닝에듀");
    expect(T.smsFallback?.(vars)).toBe(
      "[스쿨멘토] 카카오 로그인이 연결되었습니다. 본인이 아니라면 온라인문의로 알려 주세요.",
    );
  });

  test("변수가 비면 던진다(빈 칸으로 보내지 않는다)", () => {
    expect(() => T.build({ 고객명: "", 일시: "x" })).toThrow();
    expect(() => T.build({ 고객명: "x", 일시: "" })).toThrow();
  });
});

describe("kakaoUnlinked", () => {
  const T = ALIMTALK_TEMPLATES.kakaoUnlinked;

  test("코드 환경변수, 제목, 버튼 없음", () => {
    expect(T.codeEnv).toBe("ALIGO_TPL_KAKAO_UNLINKED");
    expect(T.subject).toBe("카카오 로그인 연결이 해제되었습니다");
    expect(T.button).toBeUndefined();
  });

  test("위닝 본문과 대체 문자", () => {
    vi.stubEnv("SITE", "winning");
    expect(T.build(vars)).toBe(
      "안녕하세요, 김하늘님.\n위닝에듀 계정의 카카오 로그인 연결이 해제되었습니다.\n\n■ 해제 일시: 2026년 12월 1일 오후 3:05\n\n다음부터는 이메일과 비밀번호로 로그인해 주세요.\n\n※ 본인이 해제한 게 아니라면 비밀번호 찾기로 비밀번호를 다시 설정하고 메뉴의 온라인문의로 알려 주세요.",
    );
    const sms = T.smsFallback?.(vars) ?? "";
    expect(sms).toBe(
      "[위닝에듀] 카카오 연결이 해제되었습니다. 본인이 아니라면 온라인문의로 알려 주세요.",
    );
    expect(smsBytes(sms)).toBeLessThanOrEqual(90);
  });

  test("스쿨멘토는 브랜드만 바뀐다", () => {
    vi.stubEnv("SITE", "schoolmentor");
    expect(T.build(vars).split("\n")[1]).toBe(
      "스쿨멘토 계정의 카카오 로그인 연결이 해제되었습니다.",
    );
    expect(T.smsFallback?.(vars)).toBe(
      "[스쿨멘토] 카카오 연결이 해제되었습니다. 본인이 아니라면 온라인문의로 알려 주세요.",
    );
  });
});
