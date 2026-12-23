// 마이페이지 내 정보 탭의 카카오 연결 행: 연결 상태, 연결하기, 해제, 카카오 전용 계정, 탈퇴 안내.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { KAKAO_ERROR } from "@winning/shared/auth/kakao.js";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import { KAKAO_COPY } from "@/lib/kakao/copy";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  assign: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: false }, company: {} },
}));
vi.mock("@/lib/http/client", async (importOriginal) => {
  // api.get(...).json(schema) 와 await api.post(...) 두 모양을 모두 흉내 낸다.
  const call = (fn: (...args: unknown[]) => unknown, args: unknown[]) => {
    const result = Promise.resolve(fn(...args));
    return Object.assign(result, {
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await result),
    });
  };
  return {
    ...(await importOriginal<typeof import("@/lib/http/client")>()),
    api: {
      get: (...args: unknown[]) => call(mocks.get, args),
      post: (...args: unknown[]) => call(mocks.post, args),
    },
  };
});
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
}));

import ProfileTab from "@/components/mypage/ProfileTab";

const PROFILE = {
  id: "u1",
  name: "김학생",
  email: "a@example.com",
  phone: "01012345678",
  guardian_phone: null,
  region: null,
  school_type: "고등학교",
  school_name: "가나고",
  member_type: "student",
  role: "user",
  birth_date: null,
  gender: null,
  time_zone: "Asia/Seoul",
  marketing_agreed: true,
  ads_agreed: false,
};

function mockGet(status: unknown) {
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "auth/kakao/status") {
      if (status instanceof Error) throw status;
      return status;
    }
    const body: Record<string, unknown> = {
      "mypage/profile": PROFILE,
      "mypage/student-parent": { items: [] },
      "mypage/link-code": { code: "ABC234" },
      "mypage/tenant": { tenant: null },
    };
    if (body[path] === undefined) throw new Error(`unexpected GET ${path}`);
    return body[path];
  });
}

function renderTab({ isTeacher = false } = {}) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      <ToastProvider>
        <MemoryRouter>
          <ProfileTab
            user={{ id: "u1", email: "a@example.com" }}
            profile={{ id: "u1", name: "김학생" }}
            isParent={false}
            isTeacher={isTeacher}
            enrollment={{} as never}
          />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.assign.mockReset();
  window.sessionStorage.clear();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, assign: mocks.assign },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(cleanup);

describe("ProfileTab 회원 탈퇴 안내", () => {
  it("카카오가 연결돼 있으면 탈퇴 창에 해제 안내가 나온다", async () => {
    mockGet({ linked: true, hasPassword: true });
    renderTab();

    await screen.findByText(KAKAO_COPY.rowLinked);
    fireEvent.click(screen.getByRole("button", { name: "회원탈퇴" }));

    expect(screen.getByText(KAKAO_COPY.withdrawNotice)).toBeInTheDocument();
  });

  it("카카오가 연결돼 있지 않으면 탈퇴 창에 해제 안내가 없다", async () => {
    mockGet({ linked: false, hasPassword: true });
    renderTab();

    await screen.findByText(KAKAO_COPY.rowNotLinked);
    fireEvent.click(screen.getByRole("button", { name: "회원탈퇴" }));

    expect(
      screen.queryByText(KAKAO_COPY.withdrawNotice),
    ).not.toBeInTheDocument();
  });
});

describe("ProfileTab 카카오 전용 계정", () => {
  async function countChangeButtons(hasPassword: boolean) {
    mockGet({ linked: true, hasPassword });
    renderTab();
    await screen.findByText(KAKAO_COPY.rowLabel);
    const count = screen.getAllByRole("button", { name: "변경" }).length;
    cleanup();
    return count;
  }

  it("비밀번호가 없으면 이메일과 비밀번호 변경 버튼을 숨기고 안내를 보인다", async () => {
    const withPassword = await countChangeButtons(true);
    const kakaoOnly = await countChangeButtons(false);

    expect(kakaoOnly).toBe(withPassword - 2);

    mockGet({ linked: true, hasPassword: false });
    renderTab();
    expect(
      await screen.findByText(KAKAO_COPY.kakaoOnlyPassword),
    ).toBeInTheDocument();
    expect(screen.queryByDisplayValue("***********")).not.toBeInTheDocument();
  });

  it("비밀번호가 있으면 비밀번호 값 행을 그대로 둔다", async () => {
    mockGet({ linked: true, hasPassword: true });
    renderTab();

    await screen.findByText(KAKAO_COPY.rowLabel);
    expect(screen.getByDisplayValue("***********")).toBeInTheDocument();
    expect(
      screen.queryByText(KAKAO_COPY.kakaoOnlyPassword),
    ).not.toBeInTheDocument();
  });
});

describe("ProfileTab 카카오 연결 해제", () => {
  it("비밀번호가 있으면 비밀번호 칸 없이 확인만 받고 해제한 뒤 알린다", async () => {
    mockGet({ linked: true, hasPassword: true });
    mocks.post.mockResolvedValue(undefined);
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(KAKAO_COPY.unlinkTitle),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(KAKAO_COPY.unlinkBody)).toBeInTheDocument();
    expect(dialog.querySelector("input")).toBeNull();

    fireEvent.click(
      within(dialog).getByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );

    expect(await screen.findByText(KAKAO_COPY.unlinked)).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/unlink");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("취소하면 해제를 부르지 않고 닫는다", async () => {
    mockGet({ linked: true, hasPassword: true });
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: KAKAO_COPY.cancel }),
    );

    await vi.waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("해제가 실패하면 모달 안에 실패 문구를 보인다", async () => {
    mockGet({ linked: true, hasPassword: true });
    mocks.post.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );

    expect(
      await within(dialog).findByText(KAKAO_COPY.unlinkFailed),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: KAKAO_COPY.rowUnlink }),
    ).toBeEnabled();
  });

  it("서버가 비밀번호 없음으로 막으면 막힘 안내로 바꾼다", async () => {
    mockGet({ linked: true, hasPassword: true });
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: KAKAO_ERROR.UNLINK_NEEDS_PASSWORD,
        detail: "x",
      }),
    );
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );

    expect(
      await within(dialog).findByText(KAKAO_COPY.unlinkBlockedTitle),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: KAKAO_COPY.findPassword }),
    ).toHaveAttribute("href", "/login/find-password");
  });

  it("비밀번호가 없으면 처음부터 막힘 안내이고 해제를 부르지 않는다", async () => {
    mockGet({ linked: true, hasPassword: false });
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowUnlink }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(KAKAO_COPY.unlinkBlockedTitle),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(KAKAO_COPY.unlinkBlockedBody),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: KAKAO_COPY.findPassword }),
    ).toHaveAttribute("href", "/login/find-password");
    expect(
      within(dialog).queryByRole("button", { name: KAKAO_COPY.rowUnlink }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: KAKAO_COPY.close }),
    );
    await vi.waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });
});

describe("ProfileTab 카카오 연결 행", () => {
  it("연결하기는 돌아올 곳을 기억하고 카카오 동의 화면으로 보낸다", async () => {
    mockGet({ linked: false, hasPassword: true });
    mocks.post.mockResolvedValue({ authorizeUrl: "https://kauth.example/x" });
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowLink }),
    );

    await vi.waitFor(() =>
      expect(mocks.assign).toHaveBeenCalledWith("https://kauth.example/x"),
    );
    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/start", {
      json: { intent: "link" },
    });
    expect(
      JSON.parse(window.sessionStorage.getItem("kakao-return") ?? "null"),
    ).toEqual({ origin: "/mypage?tab=profile", redirect: null });
    const leaving = screen.getByRole("button", { name: KAKAO_COPY.leaving });
    expect(leaving).toBeDisabled();
  });

  it("연결하기가 실패하면 실패 문구를 행 근처에 보이고 다시 누를 수 있다", async () => {
    mockGet({ linked: false, hasPassword: true });
    mocks.post.mockRejectedValue(new Error("boom"));
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowLink }),
    );

    expect(await screen.findByText(KAKAO_COPY.failed)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: KAKAO_COPY.rowLink }),
    ).toBeEnabled();
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("연결하기가 네트워크 문제로 실패하면 연결 상태 확인 문구를 보인다", async () => {
    mockGet({ linked: false, hasPassword: true });
    mocks.post.mockRejectedValue(
      new ApiError({ status: null, code: "NETWORK", detail: "x" }),
    );
    renderTab();

    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowLink }),
    );

    expect(
      await screen.findByText("연결 상태를 확인한 뒤 다시 시도해 주세요."),
    ).toBeInTheDocument();
    expect(screen.queryByText(KAKAO_COPY.failed)).not.toBeInTheDocument();
  });

  it("카카오에서 뒤로 와 bfcache 로 복원되면 연결하기를 다시 누를 수 있다", async () => {
    mockGet({ linked: false, hasPassword: true });
    mocks.post.mockResolvedValue({ authorizeUrl: "https://kauth.example/x" });
    renderTab();
    fireEvent.click(
      await screen.findByRole("button", { name: KAKAO_COPY.rowLink }),
    );
    await screen.findByRole("button", { name: KAKAO_COPY.leaving });

    act(() => {
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    });

    expect(
      await screen.findByRole("button", { name: KAKAO_COPY.rowLink }),
    ).toBeEnabled();
  });

  it("선생님 화면에는 행이 없고 상태도 묻지 않는다", async () => {
    mockGet({ linked: true, hasPassword: true });
    renderTab({ isTeacher: true });

    await screen.findByDisplayValue("a@example.com");
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "mypage/profile",
        expect.anything(),
      ),
    );
    expect(screen.queryByText(KAKAO_COPY.rowLabel)).not.toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalledWith(
      "auth/kakao/status",
      expect.anything(),
    );
  });

  it("연결돼 있으면 연결됨과 해제 버튼을 보인다", async () => {
    mockGet({ linked: true, hasPassword: true });
    renderTab();

    expect(await screen.findByText(KAKAO_COPY.rowLabel)).toBeInTheDocument();
    expect(screen.getByText(KAKAO_COPY.rowLinked)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: KAKAO_COPY.rowUnlink }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: KAKAO_COPY.rowLink }),
    ).not.toBeInTheDocument();
  });

  it("연결돼 있지 않으면 안내 문구와 연결하기 버튼을 보인다", async () => {
    mockGet({ linked: false, hasPassword: true });
    renderTab();

    expect(
      await screen.findByText(KAKAO_COPY.rowNotLinked),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: KAKAO_COPY.rowLink }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: KAKAO_COPY.rowUnlink }),
    ).not.toBeInTheDocument();
  });

  it("상태를 읽는 중이거나 실패하면 행을 그리지 않는다", async () => {
    mockGet(new Error("boom"));
    renderTab();

    await screen.findByDisplayValue("a@example.com");
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "auth/kakao/status",
        expect.anything(),
      ),
    );
    expect(screen.queryByText(KAKAO_COPY.rowLabel)).not.toBeInTheDocument();
  });
});
