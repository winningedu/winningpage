// 프리미엄 알림톡 여섯 개의 승인 문안(2026-12-24). 글자 하나도 바뀌면 카카오가 발송을 거부한다.

import { describe, expect, test } from "vitest";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";

const button = {
  name: "위닝에듀 프리미엄 바로가기",
  linkType: "WL",
  linkTypeName: "웹링크",
  linkMo: "https://vip.winningedu.com",
  linkPc: "https://vip.winningedu.com",
};

const hello = "안녕하세요, 위닝에듀 프리미엄입니다.";

describe.each([
  {
    key: "premiumDesignated",
    env: "ALIGO_TPL_PREMIUM_DESIGNATED",
    subject: "위닝에듀 프리미엄 회원 지정 안내",
    vars: {
      학생명: "김하늘",
      시작일: "2026년 12월 24일",
      종료일: "2027년 12월 23일",
    },
    body: `${hello}

김하늘 학생이 위닝에듀 프리미엄 회원으로 지정되었습니다.

■ 이용 기간
2026년 12월 24일부터 2027년 12월 23일까지

위닝에듀 계정으로 로그인해 이용하실 수 있습니다.`,
    button,
  },
  {
    key: "premiumEnding",
    env: "ALIGO_TPL_PREMIUM_PERIOD_ENDING",
    subject: "위닝에듀 프리미엄 이용 종료 예정 안내",
    vars: { 학생명: "김하늘", 남은일수: "30", 종료일: "2027년 12월 23일" },
    body: `${hello}

김하늘 학생의 위닝에듀 프리미엄 이용 기간이 30일 남았습니다.

■ 이용 종료일
2027년 12월 23일

재등록 상담은 학생 계정의 MY서비스에서 요청하실 수 있습니다.`,
    button,
  },
  {
    key: "premiumGuide",
    env: "ALIGO_TPL_PREMIUM_GUIDE",
    subject: "학교 안내문 등록 안내",
    vars: { 학생명: "김하늘", 서비스명: "학교" },
    body: `${hello}

김하늘 학생의 학교 안내문이 등록되었습니다.

담당 컨설턴트가 안내문을 확인하고 준비를 시작합니다.`,
    button,
  },
  {
    key: "premiumReport",
    env: "ALIGO_TPL_PREMIUM_REPORT",
    subject: "리포트 자료 등록 안내",
    vars: { 학생명: "김하늘", 리포트명: "수시카드" },
    body: `${hello}

김하늘 학생의 수시카드 자료가 등록되었습니다.

위닝에듀 프리미엄에 로그인해 확인하실 수 있습니다.`,
    button,
  },
  {
    key: "premiumConsult",
    env: "ALIGO_TPL_PREMIUM_CONSULT",
    subject: "상담 요청 접수 안내",
    vars: { 학생명: "김하늘", 상담항목: "재등록" },
    body: `${hello}

김하늘 학생이 상담을 요청했습니다.

■ 상담 항목
재등록

확인 후 학생에게 연락 부탁드립니다.`,
    button: undefined,
  },
  {
    key: "premiumConsultantChanged",
    env: "ALIGO_TPL_PREMIUM_CONSULTANT_CHANGED",
    subject: "담당 컨설턴트 변경 안내",
    vars: { 학생명: "김하늘", 컨설턴트명: "박담임" },
    body: `${hello}

김하늘 학생의 담당 컨설턴트가 박담임 컨설턴트로 변경되었습니다.`,
    button,
  },
] as const)("$key", ({ key, env, subject, vars, body, button: expected }) => {
  const template = () => ALIMTALK_TEMPLATES[key];

  test("본문, 제목, 코드 환경변수가 승인 문안과 같고 대체 문자는 없다", () => {
    expect(template().codeEnv).toBe(env);
    expect(template().subject).toBe(subject);
    expect(template().build(vars)).toBe(body);
    expect(template().smsFallback).toBeUndefined();
  });

  test("버튼 주소는 프리미엄 주소다", () => {
    expect(template().button?.(vars)).toEqual(expected);
  });

  test("변수가 하나라도 비면 본문을 만들지 않는다", () => {
    for (const name of Object.keys(vars)) {
      expect(() => template().build({ ...vars, [name]: "" })).toThrow();
    }
  });
});
