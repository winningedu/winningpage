// TeacherResetPassword - 스쿨멘토 선생님 비밀번호 찾기(결정 103).
// 아이디와 휴대폰 번호로 본인을 확인한 뒤 새 비밀번호를 직접 정한다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/client";
import TeacherResetPassword from "@/pages/TeacherResetPassword";

const mockSend = vi.fn();
const mockVerify = vi.fn();
const mockPost = vi.fn();

const mockPwned = vi.fn();
const PWNED_MESSAGE =
  "유출된 적 있는 비밀번호예요. 다른 비밀번호를 입력해 주세요.";
const SAVE_FAILED = "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요";

vi.mock("@/lib/phoneVerification", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/phoneVerification")>()),
  sendPhoneCode: (...args: unknown[]) => mockSend(...args),
  verifyPhoneCode: (...args: unknown[]) => mockVerify(...args),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mockPost(...args)),
    }),
  },
}));

vi.mock("@/lib/pwnedPassword", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/pwnedPassword")>()),
  checkPwnedPassword: (...args: unknown[]) => mockPwned(...args),
}));

function renderTeacher() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/login/find-password"]}>
        <Routes>
          <Route
            path="/login/find-password"
            element={<TeacherResetPassword />}
          />
          <Route path="/login" element={<p>로그인 화면</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function requestCode() {
  fireEvent.change(screen.getByLabelText("아이디"), {
    target: { value: "ABCD2345XY7Z9K" },
  });
  fireEvent.change(screen.getByLabelText("휴대폰 번호"), {
    target: { value: "01012345678" },
  });
  fireEvent.click(screen.getByRole("button", { name: "인증번호 받기" }));
  const code = await screen.findByLabelText("인증번호");
  await waitFor(() => expect(code).toBeEnabled());
  return code;
}

async function verifyAndReachPasswordStep() {
  renderTeacher();
  const code = await requestCode();
  fireEvent.change(code, { target: { value: "123456" } });
  await screen.findByLabelText("새 비밀번호");
}

function failure(status: number, code: string, detail: string) {
  return new ApiError({ status, code, detail });
}

function fillPasswords(password: string, confirm: string) {
  fireEvent.change(screen.getByLabelText("새 비밀번호"), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), {
    target: { value: confirm },
  });
  fireEvent.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));
}

function expectFirstStep() {
  expect(screen.getByLabelText("아이디")).toBeEnabled();
  expect(screen.getByLabelText("휴대폰 번호")).toBeEnabled();
  expect(screen.getByLabelText("인증번호")).toBeDisabled();
  expect(screen.getByLabelText("인증번호")).toHaveValue("");
  expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
  expect(screen.queryByLabelText("새 비밀번호 확인")).toBeNull();
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSend.mockResolvedValue({
    ok: true,
    expiresIn: 180,
    cooldown: 60,
    dryRun: false,
  });
  mockVerify.mockResolvedValue({ ok: true });
  mockPwned.mockResolvedValue("ok");
});

afterEach(() => vi.unstubAllGlobals());

describe("TeacherResetPassword 휴대폰 인증", () => {
  it("인증번호 받기는 reset_password 목적으로 번호를 보내고 인증번호 입력을 연다", async () => {
    renderTeacher();

    expect(screen.getByLabelText("인증번호")).toBeDisabled();
    await requestCode();

    expect(mockSend).toHaveBeenCalledWith("01012345678", "reset_password");
    expect(
      await screen.findByRole("button", { name: /초 후 다시 보내기/ }),
    ).toBeDisabled();
  });

  it("인증번호 6자리를 채우면 곧바로 검증하고 새 비밀번호 입력을 보여 준다", async () => {
    renderTeacher();
    const code = await requestCode();

    fireEvent.change(code, { target: { value: "123456" } });

    expect(await screen.findByLabelText("새 비밀번호")).toHaveAttribute(
      "placeholder",
      "8자 이상, 영문과 숫자 포함",
    );
    expect(screen.getByLabelText("새 비밀번호 확인")).toBeInTheDocument();
    expect(mockVerify).toHaveBeenCalledWith(
      "01012345678",
      "123456",
      "reset_password",
    );
  });
});

describe("TeacherResetPassword 새 비밀번호", () => {
  it("성공하면 아이디와 번호와 비밀번호를 보내고 로그인 안내를 보여 준다", async () => {
    mockPost.mockResolvedValueOnce({});
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith("auth/teacher-reset-password", {
      json: {
        loginId: "ABCD2345XY7Z9K",
        phone: "01012345678",
        password: "NewPass123",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인하러 가기" }));
    expect(await screen.findByText("로그인 화면")).toBeInTheDocument();
  });

  it("규칙에 맞지 않는 비밀번호는 서버로 보내지 않고 규칙 문구를 보여 준다", async () => {
    await verifyAndReachPasswordStep();

    fillPasswords("onlyletters", "onlyletters");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "8자 이상, 영문과 숫자를 함께 써 주세요",
    );
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("확인 비밀번호가 다르면 서버로 보내지 않고 불일치 문구를 보여 준다", async () => {
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass124");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "새 비밀번호가 서로 다릅니다.",
    );
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("TEACHER_NOT_MATCHED 는 서버 문구를 보여 주고 인증과 입력한 비밀번호를 유지한 채 아이디를 고쳐 다시 보낼 수 있다", async () => {
    mockPost
      .mockRejectedValueOnce(
        failure(
          400,
          "TEACHER_NOT_MATCHED",
          "아이디와 휴대폰 번호를 다시 확인해 주세요.",
        ),
      )
      .mockResolvedValueOnce({});
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "아이디와 휴대폰 번호를 다시 확인해 주세요.",
    );
    expect(screen.getByLabelText("새 비밀번호")).toHaveValue("NewPass123");
    expect(screen.getByLabelText("새 비밀번호 확인")).toHaveValue("NewPass123");
    expect(screen.getByLabelText("아이디")).toBeEnabled();

    fireEvent.change(screen.getByLabelText("아이디"), {
      target: { value: "ZZZZ2345XY7Z9K" },
    });
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(mockPost.mock.calls[1]?.[1]).toMatchObject({
      json: { loginId: "ZZZZ2345XY7Z9K", phone: "01012345678" },
    });
  });

  it("처음부터 다시를 누르면 안내 없이 첫 단계로 돌아가고 비밀번호 입력을 지운다", async () => {
    await verifyAndReachPasswordStep();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), {
      target: { value: "NewPass123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "처음부터 다시" }));

    expectFirstStep();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("처음부터 다시 뒤에도 60초 재전송 대기는 남아 있고 번호는 고쳐 쓸 수 있다", async () => {
    await verifyAndReachPasswordStep();

    fireEvent.click(screen.getByRole("button", { name: "처음부터 다시" }));

    expect(
      screen.getByRole("button", { name: /초 후 다시 보내기/ }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText("휴대폰 번호"), {
      target: { value: "01099998888" },
    });
    expect(screen.getByLabelText("휴대폰 번호")).toHaveValue("01099998888");
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it("VERIFICATION_EXPIRED 는 서버 문구를 보여 주고 인증번호 단계로 돌아간다", async () => {
    mockPost.mockRejectedValueOnce(
      failure(
        400,
        "VERIFICATION_EXPIRED",
        "인증 시간이 지났어요. 인증번호를 다시 받아 주세요.",
      ),
    );
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "인증 시간이 지났어요. 인증번호를 다시 받아 주세요.",
    );
    expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
    expect(screen.getByLabelText("인증번호")).toHaveValue("");
  });

  it("그 밖의 실패와 네트워크 오류는 저장 실패 문구를 보여 준다", async () => {
    mockPost.mockRejectedValueOnce(new Error("offline"));
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(await screen.findByRole("alert")).toHaveTextContent(SAVE_FAILED);
  });

  it("PASSWORD_CHANGED_REVOKE_FAILED 는 바뀐 비밀번호로 보고 안내와 로그인 버튼을 보여 준다", async () => {
    const message =
      "비밀번호는 바뀌었어요. 다른 기기의 로그인은 끊지 못했으니 새 비밀번호로 로그인한 뒤 마이페이지에서 비밀번호를 한 번 더 바꿔 주세요.";
    mockPost.mockRejectedValueOnce(
      failure(500, "PASSWORD_CHANGED_REVOKE_FAILED", message),
    );
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "로그인하러 가기" }));
    expect(await screen.findByText("로그인 화면")).toBeInTheDocument();
  });

  it("새 비밀번호 칸을 벗어날 때 유출된 비밀번호면 칸 아래에 안내를 보이고 보내지 않는다", async () => {
    mockPwned.mockResolvedValue("pwned");
    await verifyAndReachPasswordStep();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), {
      target: { value: "NewPass123" },
    });

    fireEvent.blur(screen.getByLabelText("새 비밀번호"));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeInTheDocument();
    fillPasswords("NewPass123", "NewPass123");
    await waitFor(() => expect(mockPwned).toHaveBeenCalled());
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("칸을 벗어나지 않고 바로 눌러도 유출된 비밀번호면 안내를 보이고 보내지 않는다", async () => {
    mockPwned.mockResolvedValue("pwned");
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(await screen.findByText(PWNED_MESSAGE)).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("유출 조회에 실패해도(unknown) 제출을 막지 않고 보낸다", async () => {
    mockPwned.mockResolvedValue("unknown");
    mockPost.mockResolvedValueOnce({});
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(PWNED_MESSAGE)).toBeNull();
  });

  it("서버가 PASSWORD_PWNED 를 돌려주면 새 비밀번호 칸에 같은 안내를 보이고 인증은 유지한다", async () => {
    mockPost.mockRejectedValueOnce(
      failure(400, "PASSWORD_PWNED", PWNED_MESSAGE),
    );
    await verifyAndReachPasswordStep();

    fillPasswords("NewPass123", "NewPass123");

    expect(await screen.findByText(PWNED_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("새 비밀번호")).toBeInTheDocument();
  });

  it("비밀번호를 고치면 유출 안내가 사라진다", async () => {
    mockPwned.mockResolvedValue("pwned");
    await verifyAndReachPasswordStep();
    fillPasswords("NewPass123", "NewPass123");
    await screen.findByText(PWNED_MESSAGE);

    fireEvent.change(screen.getByLabelText("새 비밀번호"), {
      target: { value: "OtherPass456" },
    });

    expect(screen.queryByText(PWNED_MESSAGE)).toBeNull();
  });
});
