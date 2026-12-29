// W2 첫 로그인 새 비밀번호. 임시 비밀번호 칸은 가린 읽기 전용 표시이고 서버로 보내지 않는다(결정 46).

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  setSession: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: mocks.getSession, setSession: mocks.setSession },
  },
}));

const pwned = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@/lib/pwnedPassword", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwnedPassword")>()),
  checkPwnedPassword: pwned.check,
}));

import { site } from "@/config/site";
import ConsoleGate from "@/pages/console/ConsoleGate";
import FirstPasswordPage from "@/pages/console/FirstPasswordPage";
import {
  homeroomMe,
  problem,
  renderRoutes,
  stubApi,
} from "@/pages/console/testUtils";

const routes = [
  {
    path: "/teacher",
    Component: ConsoleGate,
    children: [
      { path: "first-password", Component: FirstPasswordPage },
      { index: true, element: <p>대시보드 화면</p> },
    ],
  },
  { path: "/", element: <p>첫 화면</p> },
];

const basePremium = site.features.premiumSite;

const OK_BODY = {
  session: {
    access_token: "new-access",
    refresh_token: "new-refresh",
    expires_at: 1790000000,
  },
};

const PWNED_MESSAGE =
  "유출된 적 있는 비밀번호예요. 다른 비밀번호를 입력해 주세요.";
const RULE_ERROR = "8자 이상, 영문과 숫자를 함께 써 주세요";

/** POST 뒤에는 me 가 임시 비밀번호 상태를 벗어난 것으로 응답한다. */
function stubFirstPassword(post: { status?: number; body?: unknown }) {
  let changed = false;
  return stubApi({
    "GET /api/console/me": () => ({
      body: { ...homeroomMe, mustChangePassword: !changed },
    }),
    "POST /api/console/first-password": () => {
      if ((post.status ?? 200) === 200) changed = true;
      return post;
    },
  });
}

async function fill(newPw: string, confirm = newPw) {
  fireEvent.change(await screen.findByLabelText("새 비밀번호"), {
    target: { value: newPw },
  });
  fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), {
    target: { value: confirm },
  });
}

beforeEach(() => {
  pwned.check.mockResolvedValue("ok");
  mocks.setSession.mockResolvedValue({ error: null });
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});
afterEach(() => {
  site.features.premiumSite = basePremium;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("FirstPasswordPage", () => {
  it("제목, 안내, 가린 읽기 전용 임시 비밀번호 칸과 입력 칸을 보여 준다", async () => {
    stubFirstPassword({ body: OK_BODY });

    renderRoutes(routes, "/teacher/first-password");

    expect(
      await screen.findByRole("heading", { name: "새 비밀번호 설정" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "임시 비밀번호로 처음 들어오셨어요. 새 비밀번호를 정해야 다음으로 갈 수 있어요.",
      ),
    ).toBeTruthy();
    const temp = screen.getByLabelText("임시 비밀번호") as HTMLInputElement;
    expect(temp.readOnly).toBe(true);
    expect(temp.value).toBe("••••••••");
    expect(temp.tabIndex).toBe(-1);
    expect(
      (screen.getByLabelText("새 비밀번호") as HTMLInputElement).placeholder,
    ).toBe("8자 이상, 영문과 숫자 포함, 임시 비밀번호와 다르게");
    expect(
      (screen.getByLabelText("새 비밀번호 확인") as HTMLInputElement)
        .placeholder,
    ).toBe("한 번 더 입력");
  });

  it.each([
    ["짧음", "Ab1"],
    ["영문 없음", "12345678"],
    ["숫자 없음", "abcdefgh"],
  ])(
    "규칙에 맞지 않으면(%s) 오류를 보이고 서버로 보내지 않는다",
    async (_n, pw) => {
      const calls = stubFirstPassword({ body: OK_BODY });
      renderRoutes(routes, "/teacher/first-password");
      await fill(pw);

      fireEvent.click(screen.getByRole("button", { name: "저장" }));

      expect(await screen.findByText(RULE_ERROR)).toBeTruthy();
      expect(
        screen.getByLabelText("새 비밀번호").getAttribute("aria-invalid"),
      ).toBe("true");
      expect(calls.some((c) => c.key.startsWith("POST"))).toBe(false);
    },
  );

  it("확인 칸이 다르면 새 비밀번호가 서로 다르다고 알린다", async () => {
    const calls = stubFirstPassword({ body: OK_BODY });
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123", "NewPass124");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(
      await screen.findByText("새 비밀번호가 서로 다릅니다."),
    ).toBeTruthy();
    expect(calls.some((c) => c.key.startsWith("POST"))).toBe(false);
  });

  it("저장하면 새 비밀번호만 보내고 대시보드로 이동한다", async () => {
    const calls = stubFirstPassword({ body: OK_BODY });
    const { router } = renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText("대시보드 화면")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/teacher");
    expect(calls.find((c) => c.key.startsWith("POST"))?.body).toEqual({
      password: "NewPass123",
    });
  });

  it("200 응답의 새 세션을 setSession 으로 넣은 뒤 대시보드로 이동한다", async () => {
    stubFirstPassword({ body: OK_BODY });
    const { router } = renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText("대시보드 화면")).toBeTruthy();
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "new-access",
      refresh_token: "new-refresh",
    });
    expect(router.state.location.pathname).toBe("/teacher");
  });

  it.each([
    ["저장 성공", { body: OK_BODY }],
    ["이미 설정함(409)", problem(409, "NOT_REQUIRED", "x")],
  ])("프리미엄은 %s 뒤에 첫 화면으로 간다", async (_name, post) => {
    site.features.premiumSite = true;
    stubFirstPassword(post);
    const { router } = renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText("첫 화면")).toBeTruthy();
    // 콘솔의 문과 이 화면이 둘 다 이동시키므로 늦은 이동까지 기다려 본다.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(router.state.location.pathname).toBe("/");
  });

  it("setSession 이 실패하면 오류 토스트를 보이고 화면에 머문다", async () => {
    mocks.setSession.mockResolvedValue({ error: new Error("x") });
    stubFirstPassword({ body: OK_BODY });
    const { router } = renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요",
    );
    expect(router.state.location.pathname).toBe("/teacher/first-password");
  });

  it("임시 비밀번호와 같다는 응답이면 새 비밀번호 칸에 오류를 보인다", async () => {
    stubFirstPassword(problem(400, "PASSWORD_SAME_AS_TEMP", "x"));
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(
      await screen.findByText("임시 비밀번호와 다르게 써 주세요"),
    ).toBeTruthy();
  });

  it("서버가 규칙 위반(PASSWORD_NO_DIGIT)을 돌려주면 디자인 문구를 보인다", async () => {
    stubFirstPassword(problem(400, "PASSWORD_NO_DIGIT", "x"));
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText(RULE_ERROR)).toBeTruthy();
  });

  it("이미 설정했다는 응답(409 NOT_REQUIRED)이면 대시보드로 보낸다", async () => {
    stubFirstPassword(problem(409, "NOT_REQUIRED", "x"));
    const { router } = renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/teacher"),
    );
  });

  it("서버 오류면 오류 토스트를 보이고 화면에 머문다", async () => {
    stubFirstPassword({ status: 500, body: {} });
    const { router } = renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect((await screen.findByRole("status")).textContent).toBe(
      "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요",
    );
    expect(router.state.location.pathname).toBe("/teacher/first-password");
  });

  it("새 비밀번호 칸을 벗어날 때 유출된 비밀번호면 칸 아래에 안내를 보이고 저장을 막는다", async () => {
    pwned.check.mockResolvedValue("pwned");
    const calls = stubFirstPassword({ body: OK_BODY });
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.blur(screen.getByLabelText("새 비밀번호"));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(pwned.check).toHaveBeenCalled());
    expect(calls.some((c) => c.key.startsWith("POST"))).toBe(false);
  });

  it("칸을 벗어나지 않고 바로 저장해도 유출된 비밀번호면 안내를 보이고 보내지 않는다", async () => {
    pwned.check.mockResolvedValue("pwned");
    const calls = stubFirstPassword({ body: OK_BODY });
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    expect(calls.some((c) => c.key.startsWith("POST"))).toBe(false);
  });

  it("유출 조회가 끝나기 전에 저장을 두 번 눌러도 한 번만 보낸다", async () => {
    let finishLookup!: (value: "ok") => void;
    pwned.check.mockReturnValue(
      new Promise((resolve) => {
        finishLookup = resolve;
      }),
    );
    const calls = stubFirstPassword({ body: OK_BODY });
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    const save = screen.getByRole("button", { name: "저장" });
    fireEvent.click(save);
    fireEvent.click(save);
    finishLookup("ok");

    expect(await screen.findByText("대시보드 화면")).toBeTruthy();
    expect(calls.filter((c) => c.key.startsWith("POST"))).toHaveLength(1);
  });

  it("확인에 실패해도(unknown) 저장을 막지 않는다", async () => {
    pwned.check.mockResolvedValue("unknown");
    stubFirstPassword({ body: OK_BODY });
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText("대시보드 화면")).toBeTruthy();
  });

  it("서버가 PASSWORD_PWNED 를 돌려주면 새 비밀번호 칸에 같은 안내를 보인다", async () => {
    stubFirstPassword(problem(400, "PASSWORD_PWNED", "x"));
    renderRoutes(routes, "/teacher/first-password");
    await fill("NewPass123");

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByText(PWNED_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
