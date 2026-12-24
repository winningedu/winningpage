// @vitest-environment jsdom
// 카카오로 떠나기 전 돌아올 곳을 기억하고, 결과 화면이 어디로 갈지 정한다.
import { beforeEach, describe, expect, it, vi } from "vitest";

const siteMock = vi.hoisted(() => ({ schoolSignup: false }));

vi.mock("@/config/site", () => ({
  site: {
    brandName: "위닝에듀",
    get features() {
      return { schoolSignup: siteMock.schoolSignup };
    },
  },
}));

import {
  decideKakaoLanding,
  kakaoSignupPath,
  rememberKakaoReturn,
  takeKakaoReturn,
} from "@/lib/kakao/flow";

beforeEach(() => {
  siteMock.schoolSignup = false;
  window.sessionStorage.clear();
  vi.unstubAllEnvs();
});

describe("돌아올 곳", () => {
  it("기억한 값을 한 번만 꺼낸다", () => {
    rememberKakaoReturn({
      origin: "/login?redirect=/mypage",
      redirect: "/mypage",
    });

    expect(takeKakaoReturn()).toEqual({
      origin: "/login?redirect=/mypage",
      redirect: "/mypage",
    });
    expect(takeKakaoReturn()).toBeNull();
  });

  it("저장소 값이 깨져 있으면 없는 것으로 본다", () => {
    window.sessionStorage.setItem("kakao-return", "{broken");
    expect(takeKakaoReturn()).toBeNull();
  });
});

describe("결과 화면 분기", () => {
  const fromLogin = { origin: "/login", redirect: "/mypage" };

  it("로그인에서 온 연결 회원은 기억한 redirect 로 간다", () => {
    expect(decideKakaoLanding("session", "login", fromLogin)).toEqual({
      kind: "session",
      to: "/mypage",
      toast: null,
    });
  });

  it("redirect 가 다른 사이트면 홈으로 간다", () => {
    expect(
      decideKakaoLanding("session", "login", {
        origin: "/login",
        redirect: "//evil.example",
      }),
    ).toEqual({ kind: "session", to: "/", toast: null });
  });

  it("가입에서 온 연결 회원은 홈으로 가고 이미 가입된 계정이라고 알린다", () => {
    expect(
      decideKakaoLanding("session", "signup", {
        origin: "/signup/method",
        redirect: null,
      }),
    ).toEqual({
      kind: "session",
      to: "/",
      toast: "이미 가입된 계정이라 로그인했어요",
    });
  });

  it("같은 이메일 회원이 있으면 비밀번호 한 번 화면으로 간다", () => {
    expect(decideKakaoLanding("link_required", "signup", null)).toEqual({
      kind: "go",
      to: "/login/kakao/link",
      notice: null,
      toast: null,
    });
  });

  it("새 가입은 가입 이어가기로 넘긴다", () => {
    expect(decideKakaoLanding("signup", "login", fromLogin)).toEqual({
      kind: "signup",
    });
  });

  it("이메일 미인증, 취소, 실패는 출발한 화면으로 돌아가 알린다", () => {
    const fromMethod = { origin: "/signup/method", redirect: null };
    expect(
      decideKakaoLanding("email_unverified", "signup", fromMethod),
    ).toEqual({
      kind: "go",
      to: "/signup/method",
      notice: "email_unverified",
      toast: null,
    });
    expect(decideKakaoLanding("cancelled", "login", fromLogin)).toEqual({
      kind: "go",
      to: "/login",
      notice: "cancelled",
      toast: null,
    });
    expect(decideKakaoLanding("error", "login", fromLogin)).toEqual({
      kind: "go",
      to: "/login",
      notice: "error",
      toast: null,
    });
  });

  it("기억한 곳이 없으면 intent 의 기본 화면으로 돌아간다", () => {
    expect(decideKakaoLanding("error", "signup", null)).toMatchObject({
      to: "/signup",
      notice: "error",
    });
    expect(decideKakaoLanding("cancelled", "login", null)).toMatchObject({
      to: "/login",
    });
  });

  it("마이페이지 연결 결과는 내 정보 탭으로 가서 토스트로 알린다", () => {
    expect(decideKakaoLanding("linked", "link", null)).toEqual({
      kind: "go",
      to: "/mypage?tab=profile",
      notice: null,
      toast: { tone: "success", text: "카카오 연결이 완료됐어요." },
    });
    expect(decideKakaoLanding("linked_to_other", "link", null)).toMatchObject({
      toast: {
        tone: "error",
        text: "이 카카오 계정은 다른 위닝에듀 계정에 연결되어 있어요. 그 계정에서 연결을 해제한 뒤 다시 시도해 주세요.",
      },
    });
    expect(decideKakaoLanding("already_linked", "link", null)).toMatchObject({
      toast: {
        tone: "error",
        text: "이 계정에는 다른 카카오 계정이 연결되어 있어요. 마이페이지에서 연결을 해제한 뒤 다시 연결해 주세요.",
      },
    });
    expect(decideKakaoLanding("cancelled", "link", null)).toMatchObject({
      to: "/mypage?tab=profile",
      toast: { tone: "error", text: "카카오 로그인을 취소했어요." },
    });
    expect(decideKakaoLanding("error", "link", null)).toMatchObject({
      toast: {
        tone: "error",
        text: "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
      },
    });
  });
});

describe("카카오 가입 다음 단계", () => {
  it("학부모는 학부모 가입 폼으로 간다", () => {
    expect(kakaoSignupPath("parent", "19800101")).toBe("/signup/parent");
  });

  it("스쿨멘토 학생은 학교 가입으로 간다(생년월일은 학생 정보 단계가 받는다)", () => {
    siteMock.schoolSignup = true;
    expect(kakaoSignupPath("student", "20120101")).toBe("/signup/student");
  });

  it("위닝 학생 14세 이상은 생년월일 화면을 건너뛴다", () => {
    expect(kakaoSignupPath("student", "20000101")).toBe("/signup/student");
  });

  it("위닝 학생 14세 미만은 보호자 인증으로 바로 간다", () => {
    vi.stubEnv("VITE_UNDER14_SIGNUP_ENABLED", "true");
    const thisYear = new Date().getFullYear();
    expect(kakaoSignupPath("student", `${thisYear - 10}0101`)).toBe(
      "/signup/student/under14/verify",
    );
  });

  it("14세 미만 가입이 닫혀 있으면 생년월일 화면이 안내한다", () => {
    vi.stubEnv("VITE_UNDER14_SIGNUP_ENABLED", "false");
    const thisYear = new Date().getFullYear();
    expect(kakaoSignupPath("student", `${thisYear - 10}0101`)).toBe(
      "/signup/student/birth",
    );
  });

  it("생년월일이 없으면 생년월일 화면부터 받는다", () => {
    expect(kakaoSignupPath("student", "")).toBe("/signup/student/birth");
  });
});
