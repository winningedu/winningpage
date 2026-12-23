// 결제 자동 취소 안내(원부 35, 36)와 환불 계좌 입력 요청(원부 37, 38). 본문은 원부 2절 승인 문안과 글자 단위로 같아야 한다.
// 정본: docs/알림톡-템플릿-원부.md "35~38", 기획 REV-02#1 584~586, REV-02-1#2.

import { afterEach, describe, expect, test, vi } from "vitest";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";

const T = ALIMTALK_TEMPLATES;

const AUTO_CANCEL_VARS = {
  고객명: "김학부모",
  주문명: "콜멘토 상담 1회",
  금액: "30,000원",
  취소사유:
    "결제 전에 주문이 종료되었습니다(학부모 반려 또는 다른 주문으로 변경).",
  환불안내: "결제하신 수단으로 전액 취소했습니다.",
};
const ACCOUNT_VARS = {
  고객명: "김학부모",
  주문명: "콜멘토 상담 1회",
  환불금액: "30,000원",
  요청사유: "가상계좌로 입금하신 금액을 돌려드리기 위해서입니다.",
};

function autoCancelBody(brand: string) {
  return [
    "안녕하세요, 김학부모님.",
    `${brand} 결제가 자동으로 취소되었습니다.`,
    "",
    "■ 주문명: 콜멘토 상담 1회",
    "■ 금액: 30,000원",
    "■ 취소 사유: 결제 전에 주문이 종료되었습니다(학부모 반려 또는 다른 주문으로 변경).",
    "■ 환불 안내: 결제하신 수단으로 전액 취소했습니다.",
    "",
    "자세한 내용은 마이페이지 결제 내역에서 확인해 주세요.",
  ].join("\n");
}

function autoCancelFallback(brand: string, www: string) {
  return [
    `[${brand}] 결제 자동 취소 안내`,
    `김학부모님, ${brand} 결제가 자동으로 취소되었습니다.`,
    "주문명: 콜멘토 상담 1회",
    "금액: 30,000원",
    "취소 사유: 결제 전에 주문이 종료되었습니다(학부모 반려 또는 다른 주문으로 변경).",
    "환불 안내: 결제하신 수단으로 전액 취소했습니다.",
    `결제 내역: ${www}/mypage?tab=payments`,
  ].join("\n");
}

function accountBody(brand: string) {
  return [
    "안녕하세요, 김학부모님.",
    `${brand} 주문의 환불을 위해 환불 받을 계좌가 필요합니다.`,
    "",
    "■ 주문명: 콜멘토 상담 1회",
    "■ 환불 금액: 30,000원",
    "■ 요청 사유: 가상계좌로 입금하신 금액을 돌려드리기 위해서입니다.",
    "",
    "마이페이지 결제 내역에서 결제하신 분 명의의 계좌를 입력해 주세요.",
    "학생이 결제한 주문은 학생 명의 계좌가 없으면 학부모 명의 계좌로도 받을 수 있습니다.",
  ].join("\n");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each([
  ["위닝", "winning", "위닝에듀", "https://www.winningedu.com"],
  ["스쿨멘토", "schoolmentor", "스쿨멘토", "https://www.schoolmentor.kr"],
])("%s 사이트", (_name, site, brand, www) => {
  test("결제 자동 취소 안내 본문, 대체문자, 버튼이 원부 문안과 같다", () => {
    vi.stubEnv("SITE", site);
    const t = T.paymentAutoCanceled;
    expect(t.subject).toBe("결제 자동 취소 안내");
    expect(t.build(AUTO_CANCEL_VARS)).toBe(autoCancelBody(brand));
    expect(t.smsFallback?.(AUTO_CANCEL_VARS)).toBe(
      autoCancelFallback(brand, www),
    );
    expect(t.button?.(AUTO_CANCEL_VARS)).toEqual({
      name: "결제 내역 보기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${www}/mypage?tab=payments`,
      linkPc: `${www}/mypage?tab=payments`,
    });
  });

  test("환불 계좌 입력 요청 본문과 버튼이 원부 문안과 같고 대체문자가 없다", () => {
    vi.stubEnv("SITE", site);
    const t = T.refundAccountRequest;
    expect(t.subject).toBe("환불 계좌 입력 요청");
    expect(t.build(ACCOUNT_VARS)).toBe(accountBody(brand));
    expect(t.smsFallback).toBeUndefined();
    expect(t.button?.(ACCOUNT_VARS)).toEqual({
      name: "환불 계좌 입력하기",
      linkType: "WL",
      linkTypeName: "웹링크",
      linkMo: `${www}/mypage?tab=payments`,
      linkPc: `${www}/mypage?tab=payments`,
    });
  });
});

describe("환경변수와 대체문자 범위", () => {
  test("두 템플릿은 사이트와 상관없이 같은 환경변수 이름을 쓴다", () => {
    expect(T.paymentAutoCanceled.codeEnv).toBe(
      "ALIGO_TPL_PAYMENT_AUTO_CANCELED",
    );
    expect(T.refundAccountRequest.codeEnv).toBe(
      "ALIGO_TPL_REFUND_ACCOUNT_REQUEST",
    );
  });

  test("결제 자동 취소 안내는 알림톡 실패 때 대체문자를 보내고 환불 계좌 입력 요청은 대체문자가 없다", () => {
    expect(T.paymentAutoCanceled.smsFallback).toBeTypeOf("function");
    expect(T.refundAccountRequest.smsFallback).toBeUndefined();
  });

  test("스쿨멘토 사이트에서 대체문자가 있는 템플릿은 결제 자동 취소 안내를 포함한다", () => {
    vi.stubEnv("SITE", "schoolmentor");
    expect(T.paymentAutoCanceled.smsFallback?.(AUTO_CANCEL_VARS)).toContain(
      "[스쿨멘토]",
    );
  });
});
