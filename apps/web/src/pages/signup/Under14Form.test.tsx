import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider, useSignup } from "@/context/SignupContext";
import { trackEvent } from "@/lib/analytics";
import { ApiError } from "@/lib/http/client";
import Under14Form from "@/pages/signup/Under14Form";

const mocks = vi.hoisted(() => {
  import.meta.env.VITE_UNDER14_SIGNUP_ENABLED = "true";
  return {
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
  };
});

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

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

// 비밀번호를 뺀 나머지 항목을 모두 채운 상태로 시작한다.
function Seed({ birth = "20120305" }: { birth?: string }) {
  const {
    setMemberType,
    updateFormData,
    updateAgreements,
    updateVerification,
    setBirthDate,
  } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    setMemberType("student");
    setBirthDate(birth);
    updateFormData({
      name: "홍길동",
      phone: "010-1234-5678",
      email: "a@example.com",
      emailCode: "123456",
      region: "서울",
      schoolType: "N수생",
      schoolName: "위닝고",
      guardianPhone: "010-9999-8888",
      guardianConsent: true,
    });
    updateAgreements({
      service: true,
      privacyRequired: true,
      identityRequired: true,
    });
    updateVerification("pass", {
      verified: true,
      requestId: "req",
      mobile: "01099998888",
    });
    updateVerification("email", {
      requested: true,
      verified: true,
      checked: true,
      available: true,
    });
  }, []);
  return null;
}

function renderForm(birth?: string) {
  render(
    <MemoryRouter>
      <SignupProvider>
        <Seed {...(birth === undefined ? {} : { birth })} />
        <Under14Form />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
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

describe("Under14Form 유출 비밀번호", () => {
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
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    expect(mocks.applySignupPassword).not.toHaveBeenCalled();
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("가입이 저장되면 signup_complete 이벤트를 under14로 보낸다", async () => {
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith("signup_complete", {
        member_type: "under14",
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
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("계정을 만든 뒤 가입 처리 중 예외가 나면 일반 실패 문구를 보이고 버튼을 되돌린다", async () => {
    mocks.completeProfile.mockRejectedValue(new Error("세션 심기 실패"));
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(
      await screen.findByText(
        "가입 처리 중 오류가 발생했습니다: 세션 심기 실패",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();
  });

  it("유출 조회가 실패해도 가입은 진행된다", async () => {
    mocks.checkPwnedPassword.mockResolvedValue("unknown");
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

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
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(/비밀번호 설정에 실패했습니다/)).toBeNull();
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("그 밖의 저장 오류는 기존 실패 문구를 보인다", async () => {
    mocks.applySignupPassword.mockResolvedValue({ error: new Error("x") });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(
      await screen.findByText(/비밀번호 설정에 실패했습니다/),
    ).toBeTruthy();
    expect(screen.queryByText(PWNED_MESSAGE)).toBeNull();
  });

  it("가입 완료를 서버 라우트 본문으로 보내고 학생 생년월일은 보내되 성별은 보내지 않는다", async () => {
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    await waitFor(() => expect(mocks.completeProfile).toHaveBeenCalled());
    const body = mocks.completeProfile.mock.calls[0]?.[0];
    expect(body).toMatchObject({
      memberType: "student",
      email: "a@example.com",
    });
    expect(body.birthDate).toBe("2012-03-05");
    expect(body).not.toHaveProperty("gender");
  });

  it("생년월일이 8자리가 아니면 가입 처리 전에 생년월일 입력 단계로 돌려보낸다", async () => {
    const input = renderForm("");

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe(
        "/signup/student/birth",
      ),
    );
    expect(mocks.completeProfile).not.toHaveBeenCalled();
  });

  it("서버가 생년월일 누락으로 거절하면 입력 단계로 돌아가라고 안내한다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "birth_date_required",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(
      await screen.findByText("생년월일 입력 단계로 돌아가 주세요."),
    ).toBeTruthy();
  });

  it("서버가 만 14세 이상 생년월일로 거절하면 생년월일을 다시 확인하고 입력 단계로 돌아가라고 안내한다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "birth_date_not_under14",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(
      await screen.findByText(
        "학생 생년월일이 만 14세 미만이 아닙니다. 생년월일을 다시 확인하고 생년월일 입력 단계로 돌아가 주세요.",
      ),
    ).toBeTruthy();
  });
});

const KAKAO_PENDING = {
  mode: "signup" as const,
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01098765432",
  birthDate: "2016-05-05",
  gender: "male" as const,
};

// 카카오 결과 화면과 법정대리인 본인확인을 마친 상태(새로고침 뒤와 같다)에서 지역, 재학 구분, 약관만 더 채운다.
// 이 화면은 첫 렌더에 유형과 본인확인을 확인하므로 저장소에 미리 넣어 둔다. 카카오 값은 임시 보관 조회(모의)로 받는다.
function KakaoSeed() {
  const {
    startKakaoSignup,
    updateFormData,
    updateAgreements,
    updateVerification,
  } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    startKakaoSignup("student");
    updateFormData({
      region: "서울",
      schoolType: "N수생",
      schoolName: "위닝고",
      guardianConsent: true,
    });
    updateAgreements({
      service: true,
      privacyRequired: true,
      identityRequired: true,
    });
    updateVerification("pass", {
      verified: true,
      requestId: "req",
      mobile: "01099998888",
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
    <MemoryRouter initialEntries={["/signup/student/under14"]}>
      <SignupProvider>
        <Routes>
          <Route path="/signup/student/under14" element={<Under14Form />} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </SignupProvider>
    </MemoryRouter>,
  );
}

// 학부모 칸도 라벨이 전화번호라 학생 칸은 id로 찾는다.
function studentPhone() {
  return document.getElementById("under14-phone") as HTMLInputElement;
}

async function submitWhenReady() {
  const button = await screen.findByRole("button", { name: "다음" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

describe("Under14Form 카카오 모드", () => {
  beforeEach(() => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "done", linkCode: "LC1" });
  });

  it("이메일과 휴대폰은 카카오 값으로 잠그고 인증코드, 비밀번호, 본인 휴대폰 없음은 없다", async () => {
    renderKakaoForm();

    const email = (await screen.findByLabelText(
      "아이디(이메일)",
    )) as HTMLInputElement;
    expect(email.value).toBe("kakao@example.com");
    expect(email.disabled).toBe(true);
    expect(screen.getByText("카카오 계정 이메일로 가입해요.")).toBeTruthy();
    const phone = studentPhone();
    expect(phone.value).toBe("010-9876-5432");
    expect(phone.disabled).toBe(true);
    expect(screen.getByText("카카오 계정의 휴대폰 번호예요.")).toBeTruthy();

    expect(screen.queryByLabelText("이메일 인증코드")).toBeNull();
    expect(screen.queryByText("인증번호 보내기")).toBeNull();
    expect(screen.queryByLabelText(/^비밀번호/)).toBeNull();
    expect(screen.queryByText("학생 명의의 핸드폰이 없어요")).toBeNull();
  });

  it("카카오 휴대폰 번호가 없으면 전화번호 입력과 본인 휴대폰 없음 선택을 그대로 둔다", async () => {
    renderKakaoForm(null);

    await screen.findByText("학생 명의의 핸드폰이 없어요");
    expect(studentPhone().disabled).toBe(false);
    expect(screen.getByText("학생 명의의 핸드폰이 없어요")).toBeTruthy();
    expect(screen.queryByLabelText("이메일 인증코드")).toBeNull();
  });

  it("이메일 인증코드와 비밀번호 없이도 다음 버튼이 켜진다", async () => {
    renderKakaoForm();

    const button = await screen.findByRole("button", { name: "다음" });
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("카카오 가입으로 제출하고 비밀번호 단계는 건너뛴 뒤 완료 화면으로 간다", async () => {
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
        guardianPhone: "01099998888",
        guardianConsent: true,
        identityRequestId: "req",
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

  it("임시 보관이 사라졌으면 가입 방법 선택으로 돌아가 카카오 모드를 끝낸다", async () => {
    mocks.kakaoComplete.mockResolvedValue({ kind: "kakao", exit: "expired" });
    renderKakaoForm();

    await submitWhenReady();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent(
        "/signup/method error",
      ),
    );
    const flow = JSON.parse(
      window.sessionStorage.getItem("signup-flow") ?? "{}",
    );
    expect(flow.kakao).toBe(false);
  });

  it("카카오 모드인데 임시 보관 조회가 401이면 가입 방법 선택으로 돌아가고 모드를 끝낸다", async () => {
    seedStoredFlow(KAKAO_PENDING.phone);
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
      <MemoryRouter initialEntries={["/signup/student/under14"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/student/under14" element={<Under14Form />} />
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
    renderKakaoForm();

    expect(window.sessionStorage.getItem("signup-flow") ?? "").not.toContain(
      "kakao@example.com",
    );
    const email = (await screen.findByLabelText(
      "아이디(이메일)",
    )) as HTMLInputElement;
    expect(email.value).toBe("kakao@example.com");
  });

  it("잠긴 카카오 번호가 중복이면 같은 문구와 이메일로 가입하기 버튼을 보이고 누르면 카카오 모드를 끝내고 가입 방법 선택으로 간다", async () => {
    mocks.kakaoComplete.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_phone",
    });
    renderKakaoForm();

    await submitWhenReady();

    expect(
      await screen.findByText("이미 가입에 사용된 전화번호입니다."),
    ).toBeTruthy();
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
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("그사이 가입이 끝났으면 로그인 화면으로 보낸다", async () => {
    mocks.kakaoComplete.mockResolvedValue({
      kind: "kakao",
      exit: "signed_up",
    });
    renderKakaoForm();

    await submitWhenReady();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/login error"),
    );
  });

  it("서버가 거절하면 기존과 같은 문구를 보인다", async () => {
    mocks.kakaoComplete.mockResolvedValue({
      kind: "rejected",
      message: "duplicate_phone",
    });
    renderKakaoForm();

    await submitWhenReady();

    expect(
      await screen.findByText("이미 가입에 사용된 전화번호입니다."),
    ).toBeTruthy();
  });

  it("서버가 오늘 이후의 생년월일로 거절하면 생년월일을 다시 확인하고 입력 단계로 돌아가라고 안내한다", async () => {
    mocks.completeProfile.mockResolvedValue({
      kind: "rejected",
      message: "birth_date_not_past",
    });
    const input = renderForm();

    fireEvent.change(input, { target: { value: PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(
      await screen.findByText(
        "생년월일은 오늘보다 앞선 날짜여야 합니다. 생년월일 입력 단계로 돌아가 주세요.",
      ),
    ).toBeTruthy();
  });
});
