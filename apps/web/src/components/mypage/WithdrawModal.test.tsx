import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WithdrawModal from "@/components/mypage/WithdrawModal";
import { KAKAO_COPY } from "@/lib/kakao/copy";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  hasSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { post: mocks.post },
  hasSession: mocks.hasSession,
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { signOut: mocks.signOut } },
}));

import { ApiError } from "@/lib/http/client";

function renderModal(kakaoLinked = false) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <WithdrawModal open kakaoLinked={kakaoLinked} />
    </QueryClientProvider>,
  );
}

function goToConfirm() {
  fireEvent.click(screen.getByText("서비스를 자주 이용하지 않아서"));
  fireEvent.click(screen.getByRole("button", { name: "탈퇴 진행" }));
  fireEvent.click(screen.getByRole("button", { name: "다음" }));
  fireEvent.click(screen.getByRole("checkbox"));
}

beforeEach(() => {
  localStorage.clear();
  mocks.post.mockReset();
  mocks.post.mockReturnValue({ json: async () => ({ mode: "deleted" }) });
  mocks.hasSession.mockReset();
  mocks.hasSession.mockResolvedValue(true);
  mocks.signOut.mockReset();
  mocks.signOut.mockResolvedValue({ error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("WithdrawModal 카카오 안내", () => {
  it("카카오가 연결돼 있으면 안내 상자에 해제 안내 줄을 더한다", () => {
    renderModal(true);

    expect(screen.getByText(KAKAO_COPY.withdrawNotice)).toBeInTheDocument();
  });

  it("카카오가 연결돼 있지 않으면 해제 안내 줄이 없다", () => {
    renderModal(false);

    expect(
      screen.queryByText(KAKAO_COPY.withdrawNotice),
    ).not.toBeInTheDocument();
  });
});

describe("WithdrawModal 학습진단 초안", () => {
  it("탈퇴가 끝나면 이 기기의 학습진단 초안을 지우고 다른 키는 둔다", async () => {
    localStorage.setItem("diagnosis-draft:u1", "{}");
    localStorage.setItem("other-key", "keep");
    renderModal();

    goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    await screen.findByText("탈퇴가 완료됐어요");
    await waitFor(() =>
      expect(localStorage.getItem("diagnosis-draft:u1")).toBeNull(),
    );
    expect(localStorage.getItem("other-key")).toBe("keep");
  });
});

describe("WithdrawModal 탈퇴 요청", () => {
  it("delete-account 에 사유를 보내고 끝나면 로컬 세션을 정리한다", async () => {
    renderModal();

    goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    await screen.findByText("탈퇴가 완료됐어요");
    expect(mocks.post).toHaveBeenCalledWith("delete-account", {
      json: { reason: "서비스를 자주 이용하지 않아서" },
    });
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("요청하는 동안 탈퇴하기 버튼이 눌리지 않고 처리 중으로 바뀐다", async () => {
    let finish: () => void = () => {};
    mocks.post.mockReturnValue({
      json: () =>
        new Promise((resolve) => {
          finish = () => resolve({ mode: "deleted" });
        }),
    });
    renderModal();

    goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    expect(
      await screen.findByRole("button", { name: "처리 중..." }),
    ).toBeDisabled();
    finish();
    await screen.findByText("탈퇴가 완료됐어요");
  });

  it("서버 오류의 detail 을 보여 주고 로그아웃하지 않는다", async () => {
    mocks.post.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 500,
          code: "unknown",
          detail: "탈퇴 처리 중 오류가 발생했습니다. 다시 시도해 주세요.",
        });
      },
    });
    renderModal();

    goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    await screen.findByText(
      "탈퇴 처리 중 오류가 발생했습니다. 다시 시도해 주세요.",
    );
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "탈퇴하기" })).toBeEnabled();
  });

  it("네트워크 실패는 일반 안내 문구를 보여 준다", async () => {
    mocks.post.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: null, code: "NETWORK", detail: "n" });
      },
    });
    renderModal();

    goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    await screen.findByText(
      "탈퇴 처리에 실패했어요. 잠시 후 다시 시도해 주세요.",
    );
  });

  it("로컬 세션이 없으면 요청하지 않고 다시 로그인하라고 안내한다", async () => {
    mocks.hasSession.mockResolvedValue(false);
    renderModal();

    goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    await screen.findByText(
      "로그인 정보를 확인할 수 없어요. 다시 로그인해 주세요.",
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });
});

describe("WithdrawModal 긴 문구 줄바꿈과 높이", () => {
  it("서버 오류 문구가 break-words 다", async () => {
    mocks.post.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 500,
          code: "unknown",
          detail:
            "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        });
      },
    });
    renderModal();

    goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    expect(
      await screen.findByText(
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      ),
    ).toHaveClass("break-words");
  });

  it("패널이 화면 높이를 넘으면 스크롤된다", () => {
    renderModal();

    expect(screen.getByRole("dialog")).toHaveClass(
      "max-h-[90dvh]",
      "overflow-y-auto",
    );
  });
});
