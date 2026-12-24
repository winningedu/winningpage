// StudentInfoStep 카카오 모드: 이메일과 휴대폰은 카카오 값으로 잠그고 인증과 비밀번호 칸은 없앤다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider, useSignup } from "@/context/SignupContext";
import StudentInfoStep from "@/pages/signup/school/StudentInfoStep";

const mockCheckPwnedPassword = vi.fn();

vi.mock("@/lib/pwnedPassword", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwnedPassword")>()),
  checkPwnedPassword: (...args: unknown[]) => mockCheckPwnedPassword(...args),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getUser: vi.fn(), getSession: vi.fn() } },
}));

const pendingMock = vi.hoisted(() => ({
  value: { data: undefined as unknown, error: null as unknown },
}));

vi.mock("@/lib/kakao/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kakao/api")>()),
  useKakaoPending: () => pendingMock.value,
}));

const KAKAO_PENDING = {
  mode: "signup" as const,
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01012345678",
  birthDate: "2000-05-05",
  gender: "male" as const,
};

// 카카오 결과 화면이 모드 표시를 남긴 상태(새로고침 뒤와 같다)에서 학년과 반만 더 채운다.
// 카카오 값은 임시 보관 조회(모의)로 받는다.
function KakaoSeed() {
  const { startKakaoSignup, updateFormData } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    startKakaoSignup("student");
    updateFormData({ grade: "중2", className: "3" });
  }, []);
  return null;
}

function renderKakaoStep(
  phone: string | null = KAKAO_PENDING.phone,
  onNext = vi.fn(),
) {
  pendingMock.value = { data: { ...KAKAO_PENDING, phone }, error: null };
  render(
    <SignupProvider>
      <KakaoSeed />
    </SignupProvider>,
  ).unmount();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SignupProvider>
          <StudentInfoStep
            onPrev={vi.fn()}
            onNext={onNext}
            submitError={null}
          />
        </SignupProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  pendingMock.value = { data: undefined, error: null };
  mockCheckPwnedPassword.mockReset();
});

afterEach(cleanup);

describe("StudentInfoStep 카카오 모드", () => {
  it("이메일은 카카오 값으로 잠그고 이메일 인증번호와 비밀번호 칸은 없다", () => {
    renderKakaoStep();

    const email = screen.getByLabelText("이메일 *") as HTMLInputElement;
    expect(email.value).toBe("kakao@example.com");
    expect(email).toBeDisabled();
    expect(screen.getByText("카카오 계정 이메일로 가입해요.")).toBeTruthy();
    expect(screen.queryByLabelText("이메일 인증번호")).toBeNull();
    expect(screen.queryByLabelText("비밀번호 *")).toBeNull();
    expect(screen.queryByLabelText("비밀번호 확인 *")).toBeNull();
  });

  it("잠긴 이메일과 휴대폰번호 라벨에도 필수 별표를 붙인다", () => {
    renderKakaoStep();

    expect(screen.getByLabelText("이메일 *")).toBeDisabled();
    expect(screen.getByLabelText("휴대폰번호 *")).toBeDisabled();
  });

  it("카카오 값을 받기 전에는 잠긴 칸을 그리지 않는다", () => {
    renderKakaoStep();
    cleanup();
    pendingMock.value = { data: undefined, error: null };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SignupProvider>
            <StudentInfoStep
              onPrev={vi.fn()}
              onNext={vi.fn()}
              submitError={null}
            />
          </SignupProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.queryByLabelText("이메일 *")).toBeNull();
    expect(screen.queryByLabelText("휴대폰번호 *")).toBeNull();
  });

  it("카카오 휴대폰 번호가 있으면 형식을 맞춰 잠그고 문자 인증 칸은 없다", () => {
    renderKakaoStep("01012345678");

    const phone = screen.getByLabelText("휴대폰번호 *") as HTMLInputElement;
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

    expect(screen.getByLabelText("휴대폰번호 *")).toBeEnabled();
    expect(screen.getByLabelText("휴대폰 인증번호")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "인증번호 보내기" }),
    ).toBeTruthy();
    expect(screen.queryByText("카카오 계정의 휴대폰 번호예요.")).toBeNull();
  });

  it("비밀번호, 이메일 인증, 휴대폰 인증 없이도 다음으로 갈 수 있다", () => {
    renderKakaoStep("01012345678");

    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();
  });

  it("카카오 휴대폰 번호가 없으면 휴대폰 인증을 마쳐야 다음으로 갈 수 있다", () => {
    renderKakaoStep(null);

    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("다음을 누르면 비밀번호가 없으니 유출 조회 없이 다음 단계를 부른다", async () => {
    const onNext = vi.fn();
    renderKakaoStep("01012345678", onNext);

    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(mockCheckPwnedPassword).not.toHaveBeenCalled();
  });
});
