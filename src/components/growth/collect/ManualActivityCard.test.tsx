import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  MANUAL_ACTIVITY_ERROR,
  MANUAL_ACTIVITY_LIMIT_MESSAGE,
} from "@winning/shared/growth/manual-activity.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityView } from "@/lib/growth/api";
import { ApiError } from "@/lib/http/client";

const mocks = vi.hoisted(() => ({ post: vi.fn(), delete: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ApiError: (await importOriginal<typeof import("@/lib/http/client")>())
    .ApiError,
  api: { post: mocks.post, delete: mocks.delete },
}));

import { ManualActivityCard } from "@/components/growth/collect/ManualActivityCard";

interface Parse {
  parse: (value: unknown) => unknown;
}

const ROW = "33333333-3333-4333-8333-333333333333";

const saved = {
  id: ROW,
  gradeLabel: "고1",
  semester: 2,
  subjectGroup: "교과",
  subject: "통합사회",
  topic: "도시 열섬",
} as ActivityView;

function renderCard(
  onChanged = vi.fn(),
  manualActivities: ActivityView[] = [],
) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ManualActivityCard
        manualActivities={manualActivities}
        onChanged={onChanged}
      />
    </QueryClientProvider>,
  );
  return onChanged;
}

function fill() {
  fireEvent.change(screen.getByLabelText("학년"), { target: { value: "고1" } });
  fireEvent.change(screen.getByLabelText("학기"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("과목 또는 영역"), {
    target: { value: "통합사회" },
  });
  fireEvent.change(screen.getByLabelText("주제"), {
    target: { value: "도시 열섬" },
  });
}

beforeEach(() => {
  mocks.post.mockReset();
  mocks.delete.mockReset();
});
afterEach(cleanup);

describe("ManualActivityCard", () => {
  it("저장하면 서버 라우트로 보내고 끝난 뒤 목록을 다시 부른다", async () => {
    mocks.post.mockReturnValue({
      json: async (schema: Parse) => schema.parse({ id: ROW }),
    });
    const onChanged = renderCard();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "활동 추가" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(mocks.post).toHaveBeenCalledWith("growth/manual-activity", {
      json: {
        gradeLabel: "고1",
        semester: 2,
        subjectGroup: "통합사회",
        topic: "도시 열섬",
        concept: null,
        method: null,
        result: null,
        limitation: null,
      },
    });
    expect(screen.getByLabelText("주제")).toHaveValue("");
  });

  it("저장하는 동안 버튼을 막는다", async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.post.mockReturnValue({
      json: () => new Promise((resolve) => (finish = resolve)),
    });
    renderCard();
    fill();
    const button = screen.getByRole("button", { name: "활동 추가" });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    finish({ id: ROW });
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it("저장이 실패하면 안내를 보이고 목록은 다시 부르지 않는다", async () => {
    mocks.post.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    const onChanged = renderCard();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "활동 추가" }));
    expect(
      await screen.findByText(
        "활동을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("직접 입력 개수 한도(409)면 한도 안내를 보인다", async () => {
    mocks.post.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 409,
          code: MANUAL_ACTIVITY_ERROR.LIMIT,
          detail: "",
        });
      },
    });
    const onChanged = renderCard();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "활동 추가" }));
    expect(
      await screen.findByText(MANUAL_ACTIVITY_LIMIT_MESSAGE),
    ).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("빈 폼은 서버에 보내지 않고 칸마다 오류를 보인다", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "활동 추가" }));
    expect(screen.getByText("학년을 골라 주세요.")).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("삭제는 id 를 보내고 끝나면 목록을 다시 부른다", async () => {
    mocks.delete.mockReturnValue({
      json: async (schema: Parse) => schema.parse({}),
    });
    const onChanged = renderCard(vi.fn(), [saved]);
    fireEvent.click(screen.getByRole("button", { name: "도시 열섬 삭제" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(mocks.delete).toHaveBeenCalledWith("growth/manual-activity", {
      json: { id: ROW },
    });
  });

  it("삭제가 실패하면 안내를 보인다", async () => {
    mocks.delete.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    const onChanged = renderCard(vi.fn(), [saved]);
    fireEvent.click(screen.getByRole("button", { name: "도시 열섬 삭제" }));
    expect(
      await screen.findByText(
        "활동을 지우지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
