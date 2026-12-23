// StudentInfoStep 다음 버튼: 유출 조회가 끝나기 전의 중복 클릭이 다음 단계를 두 번 부르지 않는지 본다.
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentInfoStep from "@/pages/signup/school/StudentInfoStep";

const mockCheckPwnedPassword = vi.fn();

vi.mock("@/lib/pwnedPassword", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwnedPassword")>()),
  checkPwnedPassword: (...args: unknown[]) => mockCheckPwnedPassword(...args),
}));

vi.mock("@/lib/kakao/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kakao/api")>()),
  useKakaoPending: () => ({ data: undefined, error: null }),
}));

// 인증 칸은 이 테스트의 관심사가 아니다. 인증을 마친 상태만 준다.
// 라벨만 확인하려고 받은 라벨 글자를 그대로 그린다.
vi.mock("@/pages/signup/school/EmailVerifyField", () => ({
  default: ({ label }: { label: string }) => <span>{label}</span>,
}));
vi.mock("@/pages/signup/school/PhoneVerifyField", () => ({
  default: ({ label }: { label: string }) => <span>{label}</span>,
}));

const signupMock = vi.hoisted(() => ({
  isUnder14: false as boolean,
  orgType: null as string | null,
}));

vi.mock("@/context/SignupContext", () => ({
  useSignup: () => ({
    formData: {
      name: "김학생",
      password: "abc123!",
      passwordConfirm: "abc123!",
      email: "a@b.co",
      emailCode: "",
      phone: "01012345678",
      gender: "남",
      grade: "중2",
      className: "3",
      classNumber: "",
      groupName: "",
      orgCode: "",
    },
    updateFormData: vi.fn(),
    tenant: signupMock.orgType
      ? { isCatchAll: false, orgType: signupMock.orgType }
      : null,
    birthDate: "20100304",
    setBirthDate: vi.fn(),
    isUnder14: signupMock.isUnder14,
    verification: {
      email: { verified: true },
      phone: { verified: true },
      pass: { verified: false },
    },
    updateVerification: vi.fn(),
    kakao: false,
  }),
}));

describe("StudentInfoStep 다음 버튼", () => {
  beforeEach(() => {
    mockCheckPwnedPassword.mockReset();
  });

  it("유출 조회가 끝나기 전에 두 번 눌러도 다음 단계는 한 번만 부른다", async () => {
    let resolveLookup: (value: "ok") => void = () => {};
    mockCheckPwnedPassword.mockReturnValue(
      new Promise((resolve) => {
        resolveLookup = resolve;
      }),
    );
    const onNext = vi.fn();
    render(
      <MemoryRouter>
        <StudentInfoStep onPrev={vi.fn()} onNext={onNext} submitError={null} />
      </MemoryRouter>,
    );

    const next = screen.getByRole("button", { name: "다음" });
    fireEvent.click(next);
    fireEvent.click(next);
    resolveLookup("ok");

    await waitFor(() => expect(onNext).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

function renderStep() {
  render(
    <MemoryRouter>
      <StudentInfoStep onPrev={vi.fn()} onNext={vi.fn()} submitError={null} />
    </MemoryRouter>,
  );
}

describe("StudentInfoStep 필수 표시", () => {
  afterEach(cleanup);
  beforeEach(() => {
    signupMock.isUnder14 = false;
    signupMock.orgType = null;
  });

  it("필수 칸 라벨 끝에 별표를 붙인다", () => {
    renderStep();

    for (const label of [
      "이름 *",
      "비밀번호 *",
      "비밀번호 확인 *",
      "이메일 *",
      "휴대폰번호 *",
      "생년월일 *",
      "성별 *",
      "학년 *",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("선택 칸 라벨은 그대로 둔다", () => {
    signupMock.orgType = "학원";
    renderStep();

    expect(screen.getByLabelText("그룹(선택)")).toBeInTheDocument();
    expect(screen.getByLabelText("번호(선택)")).toBeInTheDocument();
  });

  it("반 칸 라벨에도 별표를 붙인다", () => {
    signupMock.orgType = "학교";
    renderStep();

    expect(screen.getByLabelText("반 *")).toBeInTheDocument();
  });

  it("14세 미만이면 휴대폰번호(선택)에 별표를 붙이지 않는다", () => {
    signupMock.isUnder14 = true;
    renderStep();

    expect(screen.getByText("휴대폰번호(선택)")).toBeInTheDocument();
    expect(screen.queryByText("휴대폰번호 *")).toBeNull();
  });

  it("제목 아래에 필수 표시 안내를 보인다", () => {
    renderStep();

    expect(
      screen.getByText("* 표시는 필수 입력 항목이에요."),
    ).toBeInTheDocument();
  });
});
