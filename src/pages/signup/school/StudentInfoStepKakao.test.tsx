// StudentInfoStep 카카오 모드: 이메일과 휴대폰은 카카오 값으로 잠그고 인증과 비밀번호 칸은 없앤다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider, useSignup } from "@/context/SignupContext";
import StudentInfoStep from "./StudentInfoStep";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getUser: vi.fn(), getSession: vi.fn() } },
}));

const KAKAO_PENDING = {
  mode: "signup" as const,
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01012345678",
  birthDate: "2000-05-05",
  gender: "male" as const,
};

// 카카오 결과 화면이 채운 상태(새로고침 뒤와 같다)에서 학년과 반만 더 채운다.
function KakaoSeed({ phone }: { phone: string | null }) {
  const { startKakaoSignup, updateFormData } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    startKakaoSignup({ ...KAKAO_PENDING, phone }, "student");
    updateFormData({ grade: "중2", className: "3" });
  }, []);
  return null;
}

function renderKakaoStep(phone: string | null = KAKAO_PENDING.phone) {
  render(
    <SignupProvider>
      <KakaoSeed phone={phone} />
    </SignupProvider>,
  ).unmount();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SignupProvider>
        <StudentInfoStep onPrev={vi.fn()} onNext={vi.fn()} submitError={null} />
      </SignupProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(cleanup);

describe("StudentInfoStep 카카오 모드", () => {
  it("이메일은 카카오 값으로 잠그고 이메일 인증번호와 비밀번호 칸은 없다", () => {
    renderKakaoStep();

    const email = screen.getByLabelText("이메일") as HTMLInputElement;
    expect(email.value).toBe("kakao@example.com");
    expect(email).toBeDisabled();
    expect(screen.getByText("카카오 계정 이메일로 가입해요.")).toBeTruthy();
    expect(screen.queryByLabelText("이메일 인증번호")).toBeNull();
    expect(screen.queryByLabelText("비밀번호")).toBeNull();
    expect(screen.queryByLabelText("비밀번호 확인")).toBeNull();
  });

  it("카카오 휴대폰 번호가 있으면 형식을 맞춰 잠그고 문자 인증 칸은 없다", () => {
    renderKakaoStep("01012345678");

    const phone = screen.getByLabelText("휴대폰번호") as HTMLInputElement;
    expect(phone.value).toBe("010-1234-5678");
    expect(phone).toBeDisabled();
    expect(screen.getByText("카카오 계정의 휴대폰 번호예요.")).toBeTruthy();
    expect(screen.queryByLabelText("휴대폰 인증번호")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "인증번호 보내기" }),
    ).toBeNull();
  });

  it("카카오 휴대폰 번호가 없으면 문자 인증을 그대로 둔다", () => {
    renderKakaoStep(null);

    expect(screen.getByLabelText("휴대폰번호")).toBeEnabled();
    expect(screen.getByLabelText("휴대폰 인증번호")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "인증번호 보내기" }),
    ).toBeTruthy();
    expect(screen.queryByText("카카오 계정의 휴대폰 번호예요.")).toBeNull();
  });
});
