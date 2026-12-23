import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeIsUnder14,
  SignupProvider,
  useSignup,
} from "@/context/SignupContext";

const zone = vi.hoisted(() => ({ value: "Asia/Seoul" }));
vi.mock("@winning/core/time/zone.js", () => ({
  browserTimeZone: () => zone.value,
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <SignupProvider>{children}</SignupProvider>
);

function storedFlow() {
  return JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}");
}

describe("SignupContext 학교 가입 값", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("비밀번호와 비밀번호 확인은 세션 저장소에 남기지 않고 나머지는 남긴다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });

    act(() => {
      result.current.updateFormData({
        name: "김학생",
        password: "abc123!",
        passwordConfirm: "abc123!",
      });
    });

    expect(storedFlow().formData.name).toBe("김학생");
    expect(storedFlow().formData).not.toHaveProperty("password");
    expect(storedFlow().formData).not.toHaveProperty("passwordConfirm");
  });

  it("처음부터 다시 시작하면 단계와 소속이 초기화된다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.setSchoolStep(3);
      result.current.setTenant({ isCatchAll: true });
    });

    act(() => {
      result.current.resetSignup();
    });

    expect(result.current.schoolStep).toBe(1);
    expect(result.current.tenant).toBeNull();
  });
});

// 2026-11-30T16:00Z: 서울은 12-01, 로스앤젤레스는 11-30
describe("computeIsUnder14 오늘 기준", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T16:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("서울에서는 2012-12-01생이 만 14세다", () => {
    zone.value = "Asia/Seoul";
    expect(computeIsUnder14("20121201")).toBe(false);
  });

  it("로스앤젤레스에서는 같은 생일이 만 13세다", () => {
    zone.value = "America/Los_Angeles";
    expect(computeIsUnder14("20121201")).toBe(true);
  });

  it("브라우저 시간대에서 아직 오지 않은 날짜와 없는 날짜는 null이다", () => {
    zone.value = "America/Los_Angeles";
    expect(computeIsUnder14("20261201")).toBeNull();
    expect(computeIsUnder14("20240230")).toBeNull();
  });
});

const kakaoPending = {
  mode: "signup" as const,
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01012345678",
  birthDate: "2008-03-02",
  gender: "female" as const,
};

describe("SignupContext 카카오 모드", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("학생으로 카카오 가입을 시작하면 모드 표시와 유형만 정한다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });

    act(() => {
      result.current.startKakaoSignup("student");
    });

    expect(result.current.memberType).toBe("student");
    expect(result.current.kakao).toBe(true);
    expect(result.current.formData.email).toBe("");
    expect(result.current.birthDate).toBe("");
  });

  it("카카오 값을 받아 학생 칸을 채운다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("student");
    });

    act(() => {
      result.current.applyKakaoPrefill(kakaoPending);
    });

    expect(result.current.formData).toMatchObject({
      name: "김카카오",
      email: "kakao@example.com",
      phone: "01012345678",
      gender: "여",
      parentBirthDate: "",
    });
    expect(result.current.birthDate).toBe("20080302");
    expect(result.current.isUnder14).toBe(false);
  });

  it("학부모는 생년월일을 학부모 생년월일 칸에 채운다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("parent");
    });

    act(() => {
      result.current.applyKakaoPrefill({
        ...kakaoPending,
        birthDate: "1980-01-02",
        gender: null,
      });
    });

    expect(result.current.formData.parentBirthDate).toBe("19800102");
    expect(result.current.formData.gender).toBe("");
    expect(result.current.birthDate).toBe("");
  });

  it("카카오 휴대폰 번호와 생년월일이 없으면 그 칸은 비워 둔다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("student");
    });

    act(() => {
      result.current.applyKakaoPrefill({
        ...kakaoPending,
        phone: null,
        name: null,
        birthDate: null,
      });
    });

    expect(result.current.formData.phone).toBe("");
    expect(result.current.formData.name).toBe("");
    expect(result.current.birthDate).toBe("");
    expect(result.current.isUnder14).toBeNull();
  });

  it("이미 고친 이름과 성별은 다시 받아도 덮지 않는다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("student");
      result.current.applyKakaoPrefill(kakaoPending);
    });
    act(() => {
      result.current.updateFormData({ name: "고친이름", gender: "남" });
    });

    act(() => {
      result.current.applyKakaoPrefill(kakaoPending);
    });

    expect(result.current.formData.name).toBe("고친이름");
    expect(result.current.formData.gender).toBe("남");
  });

  it("세션 저장소에는 카카오 모드 표시만 남고 카카오 값은 하나도 남지 않는다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("student");
    });
    act(() => {
      result.current.applyKakaoPrefill(kakaoPending);
    });
    act(() => {
      result.current.updateFormData({ region: "서울" });
    });

    const stored = storedFlow();
    expect(stored.kakao).toBe(true);
    expect(stored.birthDate).toBe("");
    expect(stored.isUnder14).toBeNull();
    expect(stored.formData).toMatchObject({ region: "서울" });
    for (const key of ["name", "email", "phone", "gender", "parentBirthDate"]) {
      expect(stored.formData).not.toHaveProperty(key);
    }
    const raw = window.sessionStorage.getItem("signup-flow") ?? "";
    for (const value of [
      "kakao@example.com",
      "김카카오",
      "01012345678",
      "20080302",
      "2008-03-02",
    ]) {
      expect(raw).not.toContain(value);
    }
  });

  it("새로고침해도 카카오 모드와 인증 상태가 남는다(비밀번호가 없어도 지우지 않는다)", () => {
    const first = renderHook(() => useSignup(), { wrapper });
    act(() => {
      first.result.current.startKakaoSignup("student");
      first.result.current.updateVerification("phone", { verified: true });
    });
    first.unmount();

    const { result } = renderHook(() => useSignup(), { wrapper });

    expect(result.current.kakao).toBe(true);
    expect(result.current.verification.phone.verified).toBe(true);
  });

  it("이메일 가입은 지금처럼 새로고침하면 인증 상태를 지운다", () => {
    const first = renderHook(() => useSignup(), { wrapper });
    act(() => {
      first.result.current.updateVerification("phone", { verified: true });
    });
    first.unmount();

    const { result } = renderHook(() => useSignup(), { wrapper });

    expect(result.current.kakao).toBe(false);
    expect(result.current.verification.phone.verified).toBe(false);
  });

  it("카카오 모드에서 유형을 다시 고르면 칸을 비운다(값은 폼이 카카오에서 다시 받는다)", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup(null);
      result.current.applyKakaoPrefill(kakaoPending);
    });

    act(() => {
      result.current.resetForMemberType("parent");
    });

    expect(result.current.memberType).toBe("parent");
    expect(result.current.kakao).toBe(true);
    expect(result.current.formData.email).toBe("");
    expect(result.current.formData.parentBirthDate).toBe("");
  });

  it("카카오 가입을 마치면 모드만 끝내고 입력한 값과 완료 표시는 남긴다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("student");
      result.current.applyKakaoPrefill(kakaoPending);
      result.current.setSignupCompleted(true);
    });

    act(() => {
      result.current.endKakao();
    });

    expect(result.current.kakao).toBe(false);
    expect(result.current.signupCompleted).toBe(true);
    expect(result.current.formData.email).toBe("kakao@example.com");
    expect(storedFlow().kakao).toBe(false);
  });

  it("카카오 모드를 떠나면 생년월일을 포함한 카카오 값을 모두 지우고 유형은 남긴다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("student");
    });
    act(() => {
      result.current.applyKakaoPrefill(kakaoPending);
    });

    act(() => {
      result.current.leaveKakao();
    });

    expect(result.current.kakao).toBe(false);
    expect(result.current.memberType).toBe("student");
    expect(result.current.birthDate).toBe("");
    expect(result.current.isUnder14).toBeNull();
    expect(result.current.formData).toMatchObject({
      name: "",
      email: "",
      phone: "",
      gender: "",
      parentBirthDate: "",
    });
    const raw = window.sessionStorage.getItem("signup-flow") ?? "";
    expect(raw).not.toContain("20080302");
    expect(raw).not.toContain("kakao@example.com");
  });

  it("처음부터 다시 시작하면 카카오 모드도 끝난다", () => {
    const { result } = renderHook(() => useSignup(), { wrapper });
    act(() => {
      result.current.startKakaoSignup("student");
    });

    act(() => {
      result.current.resetSignup();
    });

    expect(result.current.kakao).toBe(false);
  });
});
