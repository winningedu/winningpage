import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { MyChild } from "@winning/shared/mypage/children.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RemoveChildModal from "@/components/mypage/parent/RemoveChildModal";

const mocks = vi.hoisted(() => ({ delete: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    delete: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.delete(...args)),
    }),
  },
}));

import { ApiError } from "@/lib/http/client";

const LINK_ID = "0b1f6c1e-2a43-4d3e-9a52-6f1f6e2b7c11";
const CHILD: MyChild = {
  link_id: LINK_ID,
  student_profile_id: "s1",
  link_status: "approved",
  linked_at: null,
  student_name: "김자녀",
  school_name: null,
  school_type: null,
  services: [],
};

function renderModal(onRemoved = vi.fn()) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <RemoveChildModal
        open
        child={CHILD}
        onClose={() => {}}
        onRemoved={onRemoved}
      />
    </QueryClientProvider>,
  );
  return onRemoved;
}

beforeEach(() => {
  mocks.delete.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("RemoveChildModal", () => {
  it("삭제하기를 누르면 연결 id 로 DELETE 를 보내고 끝나면 알린다", async () => {
    mocks.delete.mockResolvedValue({ link_id: LINK_ID, status: "revoked" });
    const onRemoved = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "삭제하기" }));

    await waitFor(() => expect(onRemoved).toHaveBeenCalled());
    expect(mocks.delete).toHaveBeenCalledWith(`mypage/parent-link/${LINK_ID}`);
  });

  it("실패하면 안내 문구를 보여주고 알리지 않는다", async () => {
    mocks.delete.mockRejectedValue(
      new ApiError({ status: 404, code: "link_not_found", detail: "x" }),
    );
    const onRemoved = renderModal();

    fireEvent.click(screen.getByRole("button", { name: "삭제하기" }));

    expect(
      await screen.findByText(
        "삭제에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeVisible();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it("요청하는 동안 버튼이 막힌다", async () => {
    mocks.delete.mockReturnValue(new Promise(() => {}));
    renderModal();

    fireEvent.click(screen.getByRole("button", { name: "삭제하기" }));

    expect(
      await screen.findByRole("button", { name: "삭제 중..." }),
    ).toBeDisabled();
  });
});
