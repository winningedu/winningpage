import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider, useSignup } from "@/context/SignupContext";
import { trackEvent } from "@/lib/analytics";
import { ApiError } from "@/lib/http/client";
import ParentForm from "@/pages/signup/parent/ParentForm";

const mocks = vi.hoisted(() => {
  import.meta.env.VITE_PARENT_SIGNUP_ENABLED = "true";
  return {
    tenantRequired: false,
    checkPwnedPassword: vi.fn(),
    applySignupPassword: vi.fn(),
    getUser: vi.fn(),
    completeProfile: vi.fn(),
    kakaoComplete: vi.fn(),
    signupWelcome: vi.fn(),
    clearPending: vi.fn(),
    pending: {
      data: undefined as unknown,
      error: null as unknown,
      isLoading: false,
    },
  };
});

vi.mock("@/lib/kakao/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kakao/api")>()),
  useKakaoPending: () => mocks.pending,
  useClearKakaoPending: () => ({ mutate: mocks.clearPending }),
}));

vi.mock("@/config/site", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/site")>();
  return {
    ...actual,
    site: {
      ...actual.site,
      get features() {
        return {
          ...actual.site.features,
          signupTenantRequired: mocks.tenantRequired,
        };
      },
    },
  };
});

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("@/pages/signup/api", () => ({
  useProfileRegistered: () => async () => false,
  useCompleteSignupProfile: () => ({
    mutateAsync: mocks.completeProfile,
  }),
  useKakaoCompleteProfile: () => ({
    mutateAsync: mocks.kakaoComplete,
  }),
  useSignupWelcome: () => ({ mutate: mocks.signupWelcome }),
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
function Seed() {
  const {
    setMemberType,
    updateFormData,
    updateAgreements,
    updateVerification,
  } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    setMemberType("parent");
    updateFormData({
      name: "홍길동",
      phone: "010-1234-5678",
      email: "a@example.com",
      parentBirthDate: "19800101",
      gender: "남",
    });
    updateAgreements({
      service: true,
      privacyRequired: true,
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

function renderForm() {
  render(
    <MemoryRouter>
      <SignupProvider>
        <Seed />
        <ParentForm />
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

describe("ParentForm 소속코드", () => {
  it("스쿨멘토는 필수 칸으로 보이고 빈 값 제출을 요청 전에 막는다", async () => {
    mocks.tenantRequired = true;
    const input = renderForm();
    fireEvent.change(input, { target: { value: PASSWORD } });

    expect(screen.queryByText("소속코드 (선택)")).toBeNull();
    expect(screen.getByPlaceholderText("소속코드 입력")).toBeTruthy();
    expect(screen.getByText("영문, 숫자 8자")).toBeTruthy();
    expect(screen.queryByText(/소속코드가 없으면/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(await screen.findByText("소속코드를 입력해 주세요.")).toBeTruthy();
    expect(mocks.applySignupPassword).not.toHaveBeenCalled();
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("스쿨멘토에서 형식이 틀린 코드는 기존 형식 문구로 막는다", async () => {
    mocks.tenantRequired = true;
    const input = renderForm();
    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.change(screen.getByPlaceholderText("소속코드 입력"), {
      target: { value: "ab" },
    });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(
      await screen.findByText(/소속코드 형식을 확인해 주세요/),
    ).toBeTruthy();
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("위닝은 선택 칸이고 빈 값으로도 가입된다", async () => {
    mocks.tenantRequired = false;
    const input = renderForm();
    fireEvent.change(input, { target: { value: PASSWORD } });

    expect(screen.getByText("소속코드 (선택)")).toBeTruthy();
    expect(
      screen.getByPlaceholderText("소속코드가 없으면 입력하지 마세요"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
  });
});

describe("ParentForm 유출 비밀번호", () => {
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

  it("가입이 저장되면 signup_complete 이벤트를 parent로 보낸다", async () => {
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith("signup_complete", {
        member_type: "parent",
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

  it("학부모 가입은 학생 전용 칸을 빈 문자열로 보낸다", async () => {
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
    expect(mocks.completeProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        memberType: "parent",
        region: "",
        schoolType: "",
        schoolName: "",
        birthDate: "1980-01-01",
        identityRequiredAgreed: false,
      }),
    );
  });

  it("서버가 전달한 거절 문구(not_authenticated)를 화면 문구로 바꾼다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "not_authenticated",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    expect(
      await screen.findByText(
        "로그인 세션이 만료되었습니다. 이메일 인증을 다시 진행해 주세요.",
      ),
    ).toBeTruthy();
  });
  it("가입이 저장되면 가입 축하 안내를 요청한다", async () => {
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() => expect(mocks.signupWelcome).toHaveBeenCalledTimes(1));
  });

  it("저장이 거절되면 가입 축하 안내를 요청하지 않는다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "fail",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
    expect(mocks.signupWelcome).not.toHaveBeenCalled();
  });
});

const KAKAO_PENDING = {
  mode: "signup" as const,
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01098765432",
  birthDate: "1980-01-02",
  gender: "female" as const,
};

// 카카오 결과 화면이 모드 표시를 남긴 상태로 시작한다(약관만 동의). 카카오 값은 임시 보관 조회(모의)로 받는다.
function KakaoSeed() {
  const { startKakaoSignup, updateAgreements } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    startKakaoSignup("parent");
    updateAgreements({ service: true, privacyRequired: true });
  }, []);
  return null;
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
  mocks.pending = {
    data: { ...KAKAO_PENDING, phone },
    error: null,
    isLoading: false,
  };
  render(
    <MemoryRouter initialEntries={["/signup/parent"]}>
      <SignupProvider>
        <KakaoSeed />
        <Routes>
          <Route path="/signup/parent" element={<ParentForm />} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </SignupProvider>
    </MemoryRouter>,
  );
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: "가입 완료하기" }));
}

describe("ParentForm 카카오 모드", () => {
  beforeEach(() => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "done", linkCode: null });
  });

  it("이메일과 휴대폰은 카카오 값으로 잠그고 인증번호와 비밀번호 칸은 없다", async () => {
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
  });

  it("이름, 생년월일, 성별은 카카오 값으로 채우고 고칠 수 있다", async () => {
    renderKakaoForm();

    const name = (await screen.findByLabelText("이름")) as HTMLInputElement;
    expect(name.value).toBe("김카카오");
    expect(name.disabled).toBe(false);
    const birth = screen.getByLabelText("생년월일") as HTMLInputElement;
    expect(birth.value).toBe("19800102");
    expect(birth.disabled).toBe(false);
    fireEvent.change(name, { target: { value: "김수정" } });
    expect(name.value).toBe("김수정");
  });

  it("카카오 휴대폰 번호가 없으면 지금처럼 문자 인증을 받는다", async () => {
    renderKakaoForm(null);

    const phone = (await screen.findByLabelText(
      "전화번호",
    )) as HTMLInputElement;
    expect(phone.disabled).toBe(false);
    expect(screen.getByLabelText("전화번호 인증번호")).toBeTruthy();
    expect(screen.getByText("전화번호 인증을 완료해 주세요.")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "가입 완료하기" }),
    ).toBeDisabled();
  });

  it("카카오 가입으로 제출하고 이메일 인증, 비밀번호 단계는 건너뛴다", async () => {
    renderKakaoForm();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "가입 완료하기" }),
      ).toBeEnabled(),
    );
    submit();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/parent/link",
      ),
    );
    expect(mocks.kakaoComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        memberType: "parent",
        name: "김카카오",
        email: "kakao@example.com",
        username: "kakao@example.com",
        phone: "01098765432",
        birthDate: "1980-01-02",
        gender: "여",
      }),
    );
    expect(mocks.completeProfile).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.applySignupPassword).not.toHaveBeenCalled();
    expect(mocks.checkPwnedPassword).not.toHaveBeenCalled();
    expect(mocks.signupWelcome).toHaveBeenCalled();
  });

  it("거절 문구는 이메일 가입과 같게 보인다", async () => {
    mocks.kakaoComplete.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_email",
    });
    renderKakaoForm();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "가입 완료하기" }),
      ).toBeEnabled(),
    );
    submit();

    expect(
      await screen.findByText(
        "이미 가입된 이메일입니다. 로그인 페이지에서 로그인해 주세요.",
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId("path")).toBeNull();
  });

  it("임시 보관이 사라졌으면 카카오 모드를 끝내고 가입 방법 선택으로 돌아간다", async () => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "kakao", exit: "expired" });
    renderKakaoForm();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "가입 완료하기" }),
      ).toBeEnabled(),
    );
    submit();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/method error",
      ),
    );
    const flow = JSON.parse(
      window.sessionStorage.getItem("signup-flow") ?? "{}",
    );
    expect(flow.kakao).toBe(false);
    expect(flow.memberType).toBe("parent");
  });

  it("카카오 모드인데 임시 보관 조회가 401이면 가입 방법 선택으로 돌아가고 모드를 끝낸다", async () => {
    window.sessionStorage.setItem(
      "signup-flow",
      JSON.stringify({ kakao: true, memberType: "parent" }),
    );
    mocks.pending = {
      data: undefined,
      error: new ApiError({
        status: 401,
        code: "KAKAO_PENDING_MISSING",
        detail: "expired",
      }),
      isLoading: false,
    };
    render(
      <MemoryRouter initialEntries={["/signup/parent"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/parent" element={<ParentForm />} />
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

  it("새로고침 뒤에는 저장소에 없는 카카오 이메일을 임시 보관 조회로 다시 채운다", async () => {
    window.sessionStorage.setItem(
      "signup-flow",
      JSON.stringify({ kakao: true, memberType: "parent" }),
    );
    mocks.pending = {
      data: { ...KAKAO_PENDING },
      error: null,
      isLoading: false,
    };
    render(
      <MemoryRouter initialEntries={["/signup/parent"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/parent" element={<ParentForm />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>,
    );

    const email = (await screen.findByLabelText(
      "아이디(이메일)",
    )) as HTMLInputElement;
    expect(email.value).toBe("kakao@example.com");
    expect(email.disabled).toBe(true);
  });

  it("잠긴 카카오 번호가 중복이면 같은 문구와 이메일로 가입하기 버튼을 보이고 누르면 카카오 모드를 끝내고 가입 방법 선택으로 간다", async () => {
    mocks.kakaoComplete.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_phone",
    });
    renderKakaoForm();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "가입 완료하기" }),
      ).toBeEnabled(),
    );
    submit();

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

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "가입 완료하기" }),
      ).toBeEnabled(),
    );
    submit();

    await screen.findByText(/이미 가입된 이메일입니다/);
    expect(
      screen.queryByRole("button", { name: "이메일로 가입하기" }),
    ).toBeNull();
  });

  it("가입에 성공하면 카카오 모드를 끝낸다", async () => {
    renderKakaoForm();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "가입 완료하기" }),
      ).toBeEnabled(),
    );
    submit();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/parent/link",
      ),
    );
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("그사이 가입이 끝났으면 로그인 화면으로 보낸다", async () => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "kakao", exit: "signed_up" });
    renderKakaoForm();

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "가입 완료하기" }),
      ).toBeEnabled(),
    );
    submit();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/login error"),
    );
  });
});
