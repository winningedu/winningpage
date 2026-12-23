import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import UnlinkParentModal from "@/components/mypage/UnlinkParentModal";

const mocks = vi.hoisted(() => ({
  delete: vi.fn(),
  getUser: vi.fn(),
  signIn: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    delete: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.delete(...args)),
    }),
  },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getUser: mocks.getUser, signInWithPassword: mocks.signIn },
  },
}));

import { ApiError } from "@/lib/http/client";

const LINK_ID = "0b1f6c1e-2a43-4d3e-9a52-6f1f6e2b7c11";

function renderModal() {
  const onSuccess = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <UnlinkParentModal
        open
        linkId={LINK_ID}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    </QueryClientProvider>,
  );
  return { onSuccess, onClose };
}

function submit() {
  fireEvent.change(
    screen.getByPlaceholderText("현재 비밀번호를 입력해주세요"),
    {
      target: { value: "pw" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "연결 해제" }));
}

beforeEach(() => {
  mocks.delete.mockReset();
  mocks.getUser.mockReset();
  mocks.signIn.mockReset();
  mocks.getUser.mockResolvedValue({ data: { user: { email: "a@b.c" } } });
  mocks.signIn.mockResolvedValue({ error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("UnlinkParentModal", () => {
  it("비밀번호 재확인 뒤 연결 id 로 DELETE 를 보내고 성공을 알린 뒤 닫는다", async () => {
    mocks.delete.mockResolvedValue({ link_id: LINK_ID, status: "revoked" });
    const { onSuccess, onClose } = renderModal();

    submit();

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
    expect(mocks.signIn).toHaveBeenCalledWith({
      email: "a@b.c",
      password: "pw",
    });
    expect(mocks.delete).toHaveBeenCalledWith(`mypage/parent-link/${LINK_ID}`);
  });

  it("비밀번호가 틀리면 해제를 보내지 않는다", async () => {
    mocks.signIn.mockResolvedValue({ error: new Error("bad") });
    renderModal();

    submit();

    expect(
      await screen.findByText("비밀번호가 올바르지 않습니다."),
    ).toBeVisible();
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it("해제가 실패하면 안내 문구를 보여주고 성공을 알리지 않는다", async () => {
    mocks.delete.mockRejectedValue(
      new ApiError({ status: 404, code: "link_not_found", detail: "x" }),
    );
    const { onSuccess } = renderModal();

    submit();

    expect(
      await screen.findByText(
        "연결 해제에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeVisible();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("처리하는 동안 버튼이 막힌다", async () => {
    mocks.delete.mockReturnValue(new Promise(() => {}));
    renderModal();

    submit();

    expect(
      await screen.findByRole("button", { name: "해제 중..." }),
    ).toBeDisabled();
  });
});
