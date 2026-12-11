import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { SignupProvider, useSignup } from "@/context/SignupContext";
import Under14Verify from "@/pages/signup/Under14Verify";

const mocks = vi.hoisted(() => {
  import.meta.env.VITE_UNDER14_SIGNUP_ENABLED = "true";
  return {
    runIdentityVerification: vi.fn(),
    pending: {
      data: {
        mode: "signup",
        email: "kakao@example.com",
        name: "김카카오",
        phone: "01098765432",
        birthDate: "2016-05-05",
        gender: "male",
      } as unknown,
      error: null as unknown,
      isLoading: false,
    },
  };
});

vi.mock("@/lib/kakao/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kakao/api")>()),
  useKakaoPending: () => mocks.pending,
}));

vi.mock("@/pages/signup/identityVerification", () => ({
  runIdentityVerification: mocks.runIdentityVerification,
}));

// 14세 미만 카카오 가입자가 결과 화면을 거친 상태다(모드 표시만 남고 값은 임시 보관 조회로 받는다).
function KakaoSeed() {
  const { startKakaoSignup } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    startKakaoSignup("student");
  }, []);
  return null;
}

function Probe() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

describe("Under14Verify 카카오 모드", () => {
  it("법정대리인 본인확인을 마치면 카카오 모드를 둔 채 가입 폼으로 간다", async () => {
    mocks.runIdentityVerification.mockResolvedValue({
      ok: true,
      requestId: "req",
      mobile: "01099998888",
    });
    window.sessionStorage.clear();
    render(
      <SignupProvider>
        <KakaoSeed />
      </SignupProvider>,
    ).unmount();

    render(
      <MemoryRouter initialEntries={["/signup/student/under14/verify"]}>
        <SignupProvider>
          <Routes>
            <Route
              path="/signup/student/under14/verify"
              element={<Under14Verify />}
            />
            <Route path="*" element={<Probe />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /PASS/ }));

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/student/under14",
      ),
    );
    const flow = JSON.parse(
      window.sessionStorage.getItem("signup-flow") ?? "{}",
    );
    expect(flow.kakao).toBe(true);
    expect(flow.formData).not.toHaveProperty("email");
    expect(flow.verification.pass).toMatchObject({
      verified: true,
      requestId: "req",
    });
  });
});
