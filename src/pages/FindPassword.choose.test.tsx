// FindPassword.tsx 휴대폰 경로 - 위닝에듀와 스쿨멘토 모두 새 비밀번호를 직접 정하고,
// chooseAccount 를 보내 409 choose_account 면 계정을 고르게 한다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/client";
import { PWNED_PASSWORD_MESSAGE } from "@/lib/pwnedPassword";
import FindPassword from "@/pages/FindPassword";

const state = vi.hoisted(() => ({
  siteKey: "schoolmentor",
  pwnedResult: "safe" as "safe" | "pwned" | "unknown",
  pwnedGate: null as Promise<void> | null,
}));
const mockPost = vi.fn();

vi.mock("@/config/site", () => ({
  site: {
    get key() {
      return state.siteKey;
    },
  },
}));

vi.mock("@/hooks/useSignupEnabled", () => ({ useSignupEnabled: () => false }));

// 재전송 대기(60초)를 끄고 다시 인증하는 흐름을 바로 확인한다.
vi.mock("@/hooks/useCooldown", () => ({
  useCooldown: () => ({ active: false, remaining: 0, start: () => {} }),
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
  checkPwnedPassword: async () => {
    await state.pwnedGate;
    return state.pwnedResult;
  },
}));

vi.mock("@/lib/supabase", () => ({ supabase: { auth: {} } }));

vi.mock("@/lib/phoneVerification", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/phoneVerification")>()),
  sendPhoneCode: async () => ({
    ok: true,
    expiresIn: 180,
    cooldown: 60,
    dryRun: false,
  }),
  verifyPhoneCode: async () => ({ ok: true }),
}));

// 서버의 problem 응답. extra 는 확장 멤버(accounts 등)다.
function apiError(
  status: number,
  code: string,
  detail: string,
  extra: Record<string, unknown> = {},
) {
  return new ApiError({
    status,
    code,
    detail,
    problem: {
      ...extra,
      type: "about:blank",
      title: "Error",
      status,
      detail,
      code,
    },
  });
}

const chooseError = apiError(
  409,
  "choose_account",
  "이 번호로 가입한 계정이 여러 개예요. 계정을 골라 주세요.",
  {
    accounts: [
      { accountId: "p1", maskedId: "kim*****", tenantName: "한빛중학교" },
      { accountId: "p2", maskedId: "abc*", tenantName: "새봄학원" },
    ],
  },
);

function requestBody(call: number) {
  return mockPost.mock.calls[call]?.[1]?.json;
}

async function verifyPhone() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FindPassword />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("전화번호"), {
    target: { value: "01012345678" },
  });
  fireEvent.click(screen.getByRole("button", { name: "인증번호 보내기" }));
  const code = await screen.findByLabelText("인증번호");
  await waitFor(() => expect(code).toBeEnabled());
  fireEvent.change(code, { target: { value: "123456" } });
}

beforeEach(() => {
  state.pwnedResult = "safe";
  state.pwnedGate = null;
  mockPost.mockReset();
});

const changed = {
  found: true,
  masked_email: "ab****@ex***.com",
  via: "phone",
};

const NEW_PASSWORD = "NewPass123!";

async function submitNewPassword(password = NEW_PASSWORD, confirm = password) {
  fireEvent.change(await screen.findByLabelText("새 비밀번호"), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), {
    target: { value: confirm },
  });
  fireEvent.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));
}

describe("FindPassword 스쿨멘토 새 비밀번호 직접 정하기", () => {
  it("인증이 끝나면 요청 없이 새 비밀번호 입력 칸과 규칙 안내를 보여준다", async () => {
    state.siteKey = "schoolmentor";
    await verifyPhone();

    expect(await screen.findByLabelText("새 비밀번호")).toBeInTheDocument();
    expect(screen.getByLabelText("새 비밀번호 확인")).toBeInTheDocument();
    expect(
      screen.getByText(
        "영문, 숫자, 특수문자를 모두 포함해 6자 이상 입력해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("두 칸을 모두 채우기 전에는 버튼이 눌리지 않는다", async () => {
    state.siteKey = "schoolmentor";
    await verifyPhone();

    const button = await screen.findByRole("button", {
      name: "비밀번호 바꾸기",
    });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("새 비밀번호"), {
      target: { value: NEW_PASSWORD },
    });
    expect(button).toBeDisabled();
  });

  it("규칙에 맞지 않으면 규칙 문구를 보여주고 요청하지 않는다", async () => {
    state.siteKey = "schoolmentor";
    await verifyPhone();
    await submitNewPassword("abcdef");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "영문, 숫자, 특수문자를 모두 포함해 6자 이상 입력해 주세요.",
    );
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("두 비밀번호가 다르면 불일치 문구를 보여주고 요청하지 않는다", async () => {
    state.siteKey = "schoolmentor";
    await verifyPhone();
    await submitNewPassword(NEW_PASSWORD, "Other123!");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "비밀번호가 서로 달라요.",
    );
    expect(mockPost).not.toHaveBeenCalled();
  });

  it.each(["schoolmentor", "winning"])(
    "%s 에서 성공하면 바뀐 계정의 마스킹 이메일을 보여주고 학부모 안내는 숨긴다",
    async (siteKey) => {
      state.siteKey = siteKey;
      mockPost.mockResolvedValueOnce(changed);
      await verifyPhone();
      await submitNewPassword();

      expect(
        await screen.findByText(/ab\*\*\*\*@ex\*\*\*\.com/),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/학부모 핸드폰으로 등록된 계정이에요/),
      ).toBeNull();
    },
  );

  it("학부모 핸드폰으로 찾은 계정이면 그 사실을 함께 알려 준다", async () => {
    state.siteKey = "winning";
    mockPost.mockResolvedValueOnce({
      found: true,
      masked_email: "ch****@ex***.com",
      via: "guardian_phone",
    });
    await verifyPhone();
    await submitNewPassword();

    expect(
      await screen.findByText(/학부모 핸드폰으로 등록된 계정이에요/),
    ).toBeInTheDocument();
    expect(screen.getByText(/ch\*\*\*\*@ex\*\*\*\.com/)).toBeInTheDocument();
  });

  it("chooseAccount 와 password 를 보내고 성공하면 완료 화면을 보여준다(임시비밀번호 없음)", async () => {
    state.siteKey = "schoolmentor";
    mockPost.mockResolvedValueOnce(changed);
    await verifyPhone();
    await submitNewPassword();

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "로그인하러 가기" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("임시비밀번호 복사하기")).toBeNull();
    expect(requestBody(0)).toEqual({
      phone: "01012345678",
      chooseAccount: true,
      password: NEW_PASSWORD,
    });
  });

  it("409 면 계정 카드를 보여주고, 고르면 같은 비밀번호와 accountId 로 다시 요청한다", async () => {
    state.siteKey = "schoolmentor";
    mockPost.mockRejectedValueOnce(chooseError).mockResolvedValueOnce(changed);
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByText("kim*****")).toBeInTheDocument();
    expect(screen.getByText("한빛중학교")).toBeInTheDocument();
    fireEvent.click(screen.getByText("abc*"));

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(requestBody(1)).toEqual({
      phone: "01012345678",
      chooseAccount: true,
      accountId: "p2",
      password: NEW_PASSWORD,
    });
  });

  it("유출된 비밀번호면 새 비밀번호 칸 아래에 안내를 보여주고 요청하지 않는다", async () => {
    state.siteKey = "schoolmentor";
    state.pwnedResult = "pwned";
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByText(PWNED_PASSWORD_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText("새 비밀번호")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("칸을 벗어날 때 유출 여부를 확인해 안내를 보여준다", async () => {
    state.siteKey = "schoolmentor";
    state.pwnedResult = "pwned";
    await verifyPhone();
    const field = await screen.findByLabelText("새 비밀번호");
    fireEvent.change(field, { target: { value: NEW_PASSWORD } });
    fireEvent.blur(field);

    expect(await screen.findByText(PWNED_PASSWORD_MESSAGE)).toBeInTheDocument();
  });

  it("유출 조회가 끝나기 전에 버튼을 두 번 눌러도 요청은 한 번만 보낸다", async () => {
    state.siteKey = "schoolmentor";
    let finishLookup!: () => void;
    state.pwnedGate = new Promise((resolve) => {
      finishLookup = resolve;
    });
    mockPost.mockResolvedValue(changed);
    await verifyPhone();
    fireEvent.change(await screen.findByLabelText("새 비밀번호"), {
      target: { value: NEW_PASSWORD },
    });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), {
      target: { value: NEW_PASSWORD },
    });

    const button = screen.getByRole("button", { name: "비밀번호 바꾸기" });
    fireEvent.click(button);
    fireEvent.click(button);
    finishLookup();

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it("조회에 실패해도(unknown) 막지 않고 요청한다", async () => {
    state.siteKey = "schoolmentor";
    state.pwnedResult = "unknown";
    mockPost.mockResolvedValueOnce(changed);
    await verifyPhone();
    await submitNewPassword();

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("서버가 password_pwned 로 거부하면 같은 안내를 새 비밀번호 칸 아래에 보여준다", async () => {
    state.siteKey = "schoolmentor";
    mockPost.mockRejectedValueOnce(
      apiError(400, "password_pwned", PWNED_PASSWORD_MESSAGE),
    );
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByText(PWNED_PASSWORD_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText("새 비밀번호")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("서버가 실패를 알리면 detail 을 보여주고 다시 시도할 수 있게 입력 칸을 둔다", async () => {
    state.siteKey = "schoolmentor";
    mockPost.mockRejectedValueOnce(
      apiError(
        500,
        "update_failed",
        "비밀번호 재설정에 실패했습니다. 다시 시도해 주세요.",
      ),
    );
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "비밀번호 재설정에 실패했습니다. 다시 시도해 주세요.",
    );
    expect(screen.getByLabelText("새 비밀번호")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "비밀번호 바꾸기" }),
    ).toBeInTheDocument();
  });

  it("학부모 번호 계정이 여러 개라는 409 면 안내와 가린 이메일 목록을 보여주고 이메일 재설정으로 안내한다", async () => {
    state.siteKey = "schoolmentor";
    const detail =
      "학부모 번호로 여러 계정이 등록돼 있습니다. 이메일로 비밀번호를 재설정해 주세요.";
    mockPost.mockRejectedValueOnce(
      apiError(409, "multiple_accounts", detail, {
        masked_emails: ["ki****@ex***.com", "ab****@ex***.com"],
      }),
    );
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByRole("alert")).toHaveTextContent(detail);
    expect(screen.getByText("ki****@ex***.com")).toBeInTheDocument();
    expect(screen.getByText("ab****@ex***.com")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "이메일로 재설정하기" }),
    ).toBeInTheDocument();
  });

  it("인증 시간이 지났다는 401 이면 전화번호 단계로 돌아가 detail 을 보여주고 비밀번호 칸을 지운다", async () => {
    state.siteKey = "schoolmentor";
    mockPost.mockRejectedValueOnce(
      apiError(401, "phone_not_verified", "휴대폰 인증을 먼저 완료해 주세요."),
    );
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "휴대폰 인증을 먼저 완료해 주세요.",
    );
    expect(screen.getByLabelText("전화번호")).toBeInTheDocument();
    expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
    expect(
      screen.getByRole("button", { name: "인증번호 보내기" }),
    ).toBeInTheDocument();
  });

  it("인증을 다시 마치면 비밀번호 칸이 비어 있고 지난 오류 문구는 사라진다", async () => {
    state.siteKey = "schoolmentor";
    mockPost.mockRejectedValueOnce(
      apiError(401, "phone_not_verified", "휴대폰 인증을 먼저 완료해 주세요."),
    );
    await verifyPhone();
    await submitNewPassword();
    await screen.findByLabelText("전화번호");

    fireEvent.click(screen.getByRole("button", { name: "인증번호 보내기" }));
    const code = await screen.findByLabelText("인증번호");
    await waitFor(() => expect(code).toBeEnabled());
    fireEvent.change(code, { target: { value: "654321" } });

    expect(await screen.findByLabelText("새 비밀번호")).toHaveValue("");
    expect(screen.getByLabelText("새 비밀번호 확인")).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("비밀번호는 바뀌었지만 세션 정리에 실패하면(revoke_failed) 완료 화면에 안내문을 보여준다", async () => {
    state.siteKey = "schoolmentor";
    const notice = "비밀번호는 바뀌었어요. 다른 기기의 로그인은 끊지 못했어요.";
    mockPost.mockRejectedValueOnce(apiError(500, "revoke_failed", notice));
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByRole("alert")).toHaveTextContent(notice);
    expect(
      screen.getByRole("button", { name: "로그인하러 가기" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
    expect(
      screen.queryByText("비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요."),
    ).toBeNull();
  });
});

describe("FindPassword 위닝 휴대폰 경로(스쿨멘토와 같은 경로)", () => {
  it("인증이 끝나면 임시비밀번호 대신 새 비밀번호 입력 칸을 보여준다", async () => {
    state.siteKey = "winning";
    await verifyPhone();

    expect(await screen.findByLabelText("새 비밀번호")).toBeInTheDocument();
    expect(screen.getByLabelText("새 비밀번호 확인")).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("chooseAccount 와 password 를 보내고 성공하면 완료 화면을 보여준다(임시비밀번호 없음)", async () => {
    state.siteKey = "winning";
    mockPost.mockResolvedValueOnce(changed);
    await verifyPhone();
    await submitNewPassword();

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("임시비밀번호 복사하기")).toBeNull();
    expect(requestBody(0)).toEqual({
      phone: "01012345678",
      chooseAccount: true,
      password: NEW_PASSWORD,
    });
  });

  it("409 면 계정 카드를 보여주고, 고르면 accountId 로 다시 요청한다", async () => {
    state.siteKey = "winning";
    mockPost.mockRejectedValueOnce(chooseError).mockResolvedValueOnce(changed);
    await verifyPhone();
    await submitNewPassword();

    fireEvent.click(await screen.findByText("abc*"));

    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(requestBody(1)).toMatchObject({ accountId: "p2" });
  });

  it("서버가 password_pwned 로 거부하면 새 비밀번호 칸 아래에 안내를 보여준다", async () => {
    state.siteKey = "winning";
    mockPost.mockRejectedValueOnce(
      apiError(400, "password_pwned", PWNED_PASSWORD_MESSAGE),
    );
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByText(PWNED_PASSWORD_MESSAGE)).toBeInTheDocument();
  });
});

describe("FindPassword 계정 확인과 관리자 계정 안내", () => {
  const one = [
    { accountId: "p1", maskedId: "kim*****", tenantName: "한빛중학교" },
  ];
  const confirmError = (extra: Record<string, unknown> = {}) =>
    apiError(
      409,
      "choose_account",
      "비밀번호를 바꿀 계정을 확인해 주세요.",
      { accounts: one, ...extra },
    );
  const adminNotice =
    "이 번호는 관리자 계정도 쓰고 있어요. 관리자 비밀번호는 이메일 링크로 재설정해 주세요.";

  it("계정이 1개면 가린 계정을 보여주고 확인하라고 안내하며, 누르기 전에는 다시 요청하지 않는다", async () => {
    mockPost
      .mockRejectedValueOnce(confirmError())
      .mockResolvedValueOnce(changed);
    await verifyPhone();
    await submitNewPassword();

    expect(
      await screen.findByText(
        "아래 계정의 비밀번호를 바꿔요. 맞으면 계정을 눌러 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(adminNotice)).toBeNull();
    expect(mockPost).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("kim*****"));
    expect(
      await screen.findByText(
        "비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(requestBody(1)).toMatchObject({ accountId: "p1" });
  });

  it("계정이 여러 개면 고르라고 안내한다", async () => {
    mockPost.mockRejectedValueOnce(chooseError);
    await verifyPhone();
    await submitNewPassword();

    expect(
      await screen.findByText("비밀번호를 바꿀 계정을 골라 주세요."),
    ).toBeInTheDocument();
  });

  it("관리자도 쓰는 번호면 안내를 보여주고 이메일 링크 탭으로 보낸다", async () => {
    mockPost.mockRejectedValueOnce(confirmError({ adminAccount: true }));
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByText(adminNotice)).toBeInTheDocument();
    expect(screen.getByText("kim*****")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "이메일로 재설정하기" }),
    );
    expect(screen.getByLabelText("이메일")).toBeInTheDocument();
  });

  it("관리자만 쓰는 번호면 계정 없음 대신 관리자 안내를 보여준다", async () => {
    mockPost.mockResolvedValueOnce({
      found: false,
      detail: "해당 번호로 등록된 계정이 없습니다.",
      adminAccount: true,
    });
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByText(adminNotice)).toBeInTheDocument();
    expect(screen.queryByText(/아직 가입하지 않으셨다면/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "이메일로 재설정하기" }),
    ).toBeInTheDocument();
  });

  it("학부모 번호 계정이 여러 개인 409 에도 관리자 안내를 함께 보여준다", async () => {
    mockPost.mockRejectedValueOnce(
      apiError(409, "multiple_accounts", "이메일로 재설정해 주세요.", {
        masked_emails: ["ki****@ex***.com"],
        adminAccount: true,
      }),
    );
    await verifyPhone();
    await submitNewPassword();

    expect(await screen.findByText(adminNotice)).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "이메일로 재설정하기" }),
    ).toHaveLength(1);
  });
});
