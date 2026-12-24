import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider, useSignup } from "@/context/SignupContext";
import { trackEvent } from "@/lib/analytics";
import { ApiError } from "@/lib/http/client";
import StudentForm from "@/pages/signup/StudentForm";

const mocks = vi.hoisted(() => ({
  checkPwnedPassword: vi.fn(),
  applySignupPassword: vi.fn(),
  getUser: vi.fn(),
  completeProfile: vi.fn(),
  kakaoComplete: vi.fn(),
  clearPending: vi.fn(),
  pending: {
    data: undefined as unknown,
    error: null as unknown,
    isLoading: false,
  },
}));

vi.mock("@/lib/kakao/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kakao/api")>()),
  useKakaoPending: () => mocks.pending,
  useClearKakaoPending: () => ({ mutate: mocks.clearPending }),
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("@/pages/signup/api", () => ({
  useProfileRegistered: () => async () => false,
  useCompleteSignupProfile: () => ({
    mutateAsync: mocks.completeProfile,
  }),
  useKakaoCompleteProfile: () => ({
    mutateAsync: mocks.kakaoComplete,
  }),
}));

vi.mock("@/lib/pwnedPassword", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwnedPassword")>()),
  checkPwnedPassword: mocks.checkPwnedPassword,
}));

vi.mock("@/lib/signupEmailAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/signupEmailAuth")>()),
  applySignupPassword: mocks.applySignupPassword,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getUser: mocks.getUser },
  },
}));

const PWNED_MESSAGE =
  "유출된 적 있는 비밀번호예요. 다른 비밀번호를 입력해 주세요.";
const PASSWORD = "Abcd1234!";

// 비밀번호를 뺀 나머지 항목을 모두 채운 상태로 시작한다.
function Seed({ schoolType }: { schoolType: string }) {
  const {
    setMemberType,
    setBirthDate,
    updateFormData,
    updateAgreements,
    updateVerification,
  } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    setMemberType("student");
    setBirthDate("20000101");
    updateFormData({
      name: "홍길동",
      phone: "010-1234-5678",
      email: "a@example.com",
      gender: "남",
      region: "서울",
      schoolType,
    });
    updateAgreements({
      service: true,
      privacyRequired: true,
      identityRequired: true,
    });
    updateVerification("phone", { requested: true, verified: true });
    updateVerification("email", {
      requested: true,
      verified: true,
      checked: true,
      available: true,
    });
  }, []);
  return null;
}

function renderForm(schoolType = "N수생") {
  render(
    <MemoryRouter>
      <SignupProvider>
        <Seed schoolType={schoolType} />
        <StudentForm />
      </SignupProvider>
    </MemoryRouter>,
  );
  return screen.getByLabelText(/^비밀번호/) as HTMLInputElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pending = { data: undefined, error: null, isLoading: false };
  window.sessionStorage.clear();
  mocks.checkPwnedPassword.mockResolvedValue("ok");
  mocks.applySignupPassword.mockResolvedValue({ ok: true });
  mocks.getUser.mockResolvedValue({
    data: { user: { id: "u1", email: "a@example.com" } },
    error: null,
  });
  mocks.completeProfile.mockResolvedValue({ kind: "done", linkCode: null });
});

describe("StudentForm 유출 비밀번호", () => {
  it("비밀번호 입력칸을 벗어날 때 유출된 비밀번호면 그 칸 아래에 안내를 보인다", async () => {
    mocks.checkPwnedPassword.mockResolvedValue("pwned");
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    expect(screen.queryByText(PWNED_MESSAGE)).toBeNull();
    fireEvent.blur(input);

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  it("아직 확인하지 않은 채 제출하면 유출된 비밀번호는 가입 처리 전에 막는다", async () => {
    mocks.checkPwnedPassword.mockResolvedValue("pwned");
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    expect(mocks.applySignupPassword).not.toHaveBeenCalled();
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("이메일 가입의 중복 번호 거절에는 이메일로 가입하기 버튼을 보이지 않는다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_phone",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(await screen.findByText("중복된 전화번호입니다.")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "이메일로 가입하기" }),
    ).toBeNull();
  });

  it("가입이 저장되면 signup_complete 이벤트를 student로 보낸다", async () => {
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith("signup_complete", {
        member_type: "student",
      }),
    );
  });

  it("저장이 실패하면 signup_complete 이벤트를 보내지 않는다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "fail",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("유출 조회가 실패해도 가입은 진행된다", async () => {
    mocks.checkPwnedPassword.mockResolvedValue("unknown");
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
    expect(screen.queryByText(PWNED_MESSAGE)).toBeNull();
  });

  it("저장 단계에서 유출 비밀번호로 거절되면 같은 안내를 비밀번호 칸에 보인다", async () => {
    mocks.applySignupPassword.mockResolvedValue({
      error: Object.assign(new Error("pwned"), {
        code: "weak_password",
        reasons: ["pwned"],
      }),
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(/비밀번호 설정에 실패했습니다/)).toBeNull();
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("그 밖의 저장 오류는 기존 실패 문구를 보인다", async () => {
    mocks.applySignupPassword.mockResolvedValue({ error: new Error("x") });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(
      await screen.findByText(/비밀번호 설정에 실패했습니다/),
    ).toBeTruthy();
    expect(screen.queryByText(PWNED_MESSAGE)).toBeNull();
  });

  it("가입 완료를 서버 라우트 본문으로 보낸다", async () => {
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
    expect(mocks.completeProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "홍길동",
        username: "a@example.com",
        email: "a@example.com",
        memberType: "student",
        birthDate: "2000-01-01",
        gender: "남",
        termsServiceAgreed: true,
      }),
    );
  });

  it("재학 구분이 기타면 학교명을 비운 채로 가입한다", async () => {
    const input = renderForm("기타");

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() =>
      expect(mocks.completeProfile).toHaveBeenCalledWith(
        expect.objectContaining({ schoolType: "기타", schoolName: "" }),
      ),
    );
  });

  it("기타와 N수생이 아닌 재학 구분은 학교명이 있어야 한다", async () => {
    const input = renderForm("고등학교");

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(
      await screen.findByText("재학 중인 학교명을 입력해 주세요."),
    ).toBeTruthy();
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("서버가 전달한 거절 문구(duplicate_email)를 화면 문구로 바꾼다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_email",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(
      await screen.findByText(
        "이미 가입된 이메일입니다. 로그인 페이지에서 로그인해 주세요.",
      ),
    ).toBeTruthy();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("저장 결과를 읽을 수 없으면 서버 문구를 보이고 완료 이벤트를 보내지 않는다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "unreadable",
      message: "회원 정보 저장 결과를 확인할 수 없습니다. 다시 시도해 주세요.",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(
      await screen.findByText(
        "회원 정보 저장 결과를 확인할 수 없습니다. 다시 시도해 주세요.",
      ),
    ).toBeTruthy();
    expect(trackEvent).not.toHaveBeenCalled();
  });
});

const KAKAO_PENDING = {
  mode: "signup" as const,
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01098765432",
  birthDate: "2000-05-05",
  gender: "male" as const,
};

// 카카오 결과 화면이 모드 표시만 남긴 상태(새로고침 뒤와 같다)에서 지역, 재학 구분, 약관만 더 채운다.
// 카카오 값은 저장소에 없고 임시 보관 조회(모의)로 받는다.
function KakaoSeed() {
  const { startKakaoSignup, updateFormData, updateAgreements } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    startKakaoSignup("student");
    updateFormData({ region: "서울", schoolType: "N수생" });
    updateAgreements({
      service: true,
      privacyRequired: true,
      identityRequired: true,
    });
  }, []);
  return null;
}

function seedStoredFlow(phone: string | null) {
  mocks.pending = {
    data: { ...KAKAO_PENDING, phone },
    error: null,
    isLoading: false,
  };
  render(
    <SignupProvider>
      <KakaoSeed />
    </SignupProvider>,
  ).unmount();
}

function Probe() {
  const location = useLocation();
  const state = location.state as { kakaoNotice?: string } | null;
  return (
    <p data-testid="path">
      {location.pathname} {state?.kakaoNotice ?? ""}
    </p>
  );
}

function renderKakaoForm(phone: string | null = KAKAO_PENDING.phone) {
  seedStoredFlow(phone);
  render(
    <MemoryRouter initialEntries={["/signup/student"]}>
      <SignupProvider>
        <Routes>
          <Route path="/signup/student" element={<StudentForm />} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </SignupProvider>
    </MemoryRouter>,
  );
}

async function submitWhenReady() {
  const button = await screen.findByRole("button", { name: "가입 완료하기" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

describe("StudentForm 카카오 모드", () => {
  beforeEach(() => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "done", linkCode: "LC1" });
  });

  it("이메일과 휴대폰은 카카오 값으로 잠그고 인증번호, 비밀번호, 본인 휴대폰 없음은 없다", async () => {
    renderKakaoForm();

    const email = (await screen.findByLabelText(
      "아이디(이메일)",
    )) as HTMLInputElement;
    expect(email.value).toBe("kakao@example.com");
    expect(email.disabled).toBe(true);
    expect(screen.getByText("카카오 계정 이메일로 가입해요.")).toBeTruthy();
    const phone = screen.getByLabelText("전화번호") as HTMLInputElement;
    expect(phone.value).toBe("010-9876-5432");
    expect(phone.disabled).toBe(true);
    expect(screen.getByText("카카오 계정의 휴대폰 번호예요.")).toBeTruthy();

    expect(screen.queryByLabelText("이메일 인증코드")).toBeNull();
    expect(screen.queryByLabelText("전화번호 인증번호")).toBeNull();
    expect(screen.queryByLabelText(/^비밀번호/)).toBeNull();
    expect(screen.queryByText("학생 명의의 핸드폰이 없어요")).toBeNull();
  });

  it("이름과 성별은 카카오 값으로 채우고 고칠 수 있다", async () => {
    renderKakaoForm();

    const name = (await screen.findByLabelText("이름")) as HTMLInputElement;
    expect(name.value).toBe("김카카오");
    expect(name.disabled).toBe(false);
    expect(
      (screen.getByLabelText("성별") as HTMLSelectElement | HTMLInputElement)
        .value,
    ).toBe("남");
  });

  it("카카오 휴대폰 번호가 없으면 문자 인증과 본인 휴대폰 없음 선택을 그대로 둔다", async () => {
    renderKakaoForm(null);

    const phone = (await screen.findByLabelText(
      "전화번호",
    )) as HTMLInputElement;
    expect(phone.disabled).toBe(false);
    expect(screen.getByLabelText("전화번호 인증번호")).toBeTruthy();
    expect(screen.getByText("학생 명의의 핸드폰이 없어요")).toBeTruthy();
    expect(screen.getByText("전화번호를 올바르게 입력해 주세요.")).toBeTruthy();
  });

  it("카카오 가입으로 제출하고 이메일 인증, 비밀번호 단계는 건너뛴 뒤 완료 화면으로 간다", async () => {
    renderKakaoForm();

    await submitWhenReady();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/student/complete",
      ),
    );
    expect(mocks.kakaoComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        memberType: "student",
        name: "김카카오",
        email: "kakao@example.com",
        username: "kakao@example.com",
        phone: "01098765432",
        birthDate: "2000-05-05",
        gender: "남",
      }),
    );
    expect(mocks.completeProfile).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.applySignupPassword).not.toHaveBeenCalled();
    expect(mocks.checkPwnedPassword).not.toHaveBeenCalled();
    const flow = JSON.parse(
      window.sessionStorage.getItem("signup-flow") ?? "{}",
    );
    expect(flow.linkCode).toBe("LC1");
    expect(flow.signupCompleted).toBe(true);
  });

  it("새로고침 뒤에는 저장소에 없는 카카오 이메일을 임시 보관 조회로 다시 채운다", async () => {
    renderKakaoForm();

    const stored = window.sessionStorage.getItem("signup-flow") ?? "";
    expect(stored).not.toContain("kakao@example.com");
    const email = (await screen.findByLabelText(
      "아이디(이메일)",
    )) as HTMLInputElement;
    expect(email.value).toBe("kakao@example.com");
  });

  it("카카오 값을 받는 동안은 잠긴 칸을 빈 값으로 그리지 않는다", () => {
    renderKakaoForm();
    mocks.pending = { data: undefined, error: null, isLoading: true };
    cleanup();
    render(
      <MemoryRouter initialEntries={["/signup/student"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/student" element={<StudentForm />} />
            <Route path="*" element={<Probe />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>,
    );

    expect(screen.queryByLabelText("아이디(이메일)")).toBeNull();
    expect(screen.queryByTestId("path")).toBeNull();
  });

  it("카카오 모드인데 임시 보관 조회가 401이면 가입 방법 선택으로 돌아가고 모드를 끝낸다", async () => {
    renderKakaoForm();
    mocks.pending = {
      data: undefined,
      error: new ApiError({
        status: 401,
        code: "KAKAO_PENDING_MISSING",
        detail: "expired",
      }),
      isLoading: false,
    };
    cleanup();
    render(
      <MemoryRouter initialEntries={["/signup/student"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/student" element={<StudentForm />} />
            <Route path="*" element={<Probe />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/method error",
      ),
    );
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("카카오 모드인데 임시 보관 조회가 서버 오류(500)여도 빈 화면 대신 가입 방법 선택으로 돌아간다", async () => {
    renderKakaoForm();
    mocks.pending = {
      data: undefined,
      error: new ApiError({ status: 500, code: "INTERNAL", detail: "boom" }),
      isLoading: false,
    };
    cleanup();
    render(
      <MemoryRouter initialEntries={["/signup/student"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/student" element={<StudentForm />} />
            <Route path="*" element={<Probe />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/method error",
      ),
    );
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("잠긴 카카오 번호가 중복이면 같은 문구와 이메일로 가입하기 버튼을 보이고 누르면 카카오 모드를 끝내고 가입 방법 선택으로 간다", async () => {
    mocks.kakaoComplete.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_phone",
    });
    renderKakaoForm();

    await submitWhenReady();

    expect(await screen.findByText("중복된 전화번호입니다.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "이메일로 가입하기" }));

    expect(mocks.clearPending).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/signup/method"),
    );
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("카카오 모드의 다른 거절에는 이메일로 가입하기 버튼을 보이지 않는다", async () => {
    mocks.kakaoComplete.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_email",
    });
    renderKakaoForm();

    await submitWhenReady();

    await screen.findByText(/이미 가입된 이메일입니다/);
    expect(
      screen.queryByRole("button", { name: "이메일로 가입하기" }),
    ).toBeNull();
  });

  it("가입에 성공하면 카카오 모드를 끝낸다", async () => {
    renderKakaoForm();

    await submitWhenReady();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/student/complete",
      ),
    );
    const flow = JSON.parse(
      window.sessionStorage.getItem("signup-flow") ?? "{}",
    );
    expect(flow.kakao).toBe(false);
  });

  it("임시 보관이 사라졌으면 가입 방법 선택으로 돌아간다", async () => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "kakao", exit: "expired" });
    renderKakaoForm();

    await submitWhenReady();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/method error",
      ),
    );
  });

  it("카카오 가입이 이미 끝났으면 로그인 화면으로 가고 가입 시작 화면이 덮지 않는다", async () => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "kakao", exit: "signed_up" });
    renderKakaoForm();

    await submitWhenReady();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/login error"),
    );
  });
});
