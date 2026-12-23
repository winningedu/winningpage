import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrgCodeModal from "@/components/mypage/OrgCodeModal";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";

function renderModal(props: { onChanged?: (name: string) => void } = {}) {
  const onClose = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <OrgCodeModal open profileId="p1" onClose={onClose} {...props} />
    </QueryClientProvider>,
  );
  return onClose;
}

function submit(code = "ABCD2345") {
  fireEvent.change(screen.getByPlaceholderText(/소속코드 입력/), {
    target: { value: code },
  });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
}

function failWith(status: number, code: string) {
  mocks.post.mockRejectedValue(new ApiError({ status, code, detail: "서버" }));
}

beforeEach(() => {
  mocks.post.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("OrgCodeModal", () => {
  it("없는 소속코드는 소속코드를 다시 확인하라고 안내한다", async () => {
    failWith(404, "tenant_code_not_found");
    renderModal();

    submit();

    expect(
      await screen.findByText(
        "존재하지 않는 소속코드입니다. 소속코드를 다시 확인해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("올해 학적이 다른 기관에 있으면 옛 화면처럼 일반 실패 문구를 보인다", async () => {
    failWith(409, "tenant_other_enrollment");
    renderModal();

    submit();

    expect(
      await screen.findByText(
        "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("코드를 정규화해 /api/mypage/tenant 로 보내고 소속명을 알린 뒤 닫는다", async () => {
    mocks.post.mockResolvedValue({ name: "가온학원" });
    const onChanged = vi.fn();
    const onClose = renderModal({ onChanged });

    submit("abcd2345");

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith("가온학원"));
    expect(onClose).toHaveBeenCalled();
    expect(mocks.post).toHaveBeenCalledWith("mypage/tenant", {
      json: { code: "ABCD2345" },
    });
  });

  it.each([
    [409, "tenant_already_set", "이미 소속이 설정되어 있어요."],
    [
      429,
      "too_many_tenant_attempts",
      "시도 횟수를 초과했어요. 잠시 후 다시 시도해 주세요.",
    ],
    [403, "QA_ACCOUNT_RESTRICTED", "QA 계정이라 이 기능은 작동하지 않아요."],
    [500, "INTERNAL_ERROR", "저장에 실패했습니다. 잠시 후 다시 시도해 주세요."],
  ])("%i %s 는 정해진 문구로 보여준다", async (status, code, text) => {
    failWith(status, code);
    renderModal();

    submit();

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("형식이 틀리면 서버를 부르지 않는다", async () => {
    renderModal();

    submit("short");

    expect(
      await screen.findByText(/소속코드 형식을 확인해 주세요/),
    ).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("저장하는 동안 버튼이 막힌다", async () => {
    mocks.post.mockReturnValue(new Promise(() => {}));
    renderModal();

    submit();

    expect(
      await screen.findByRole("button", { name: "저장 중..." }),
    ).toBeDisabled();
  });
});
