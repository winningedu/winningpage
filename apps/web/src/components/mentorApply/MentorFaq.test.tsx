// MentorFaq: /api/mentor-apply/faq 의 문항과 카피로 그린다. 실패하거나 0행이면 apps/web/src/data/mentorApply 의 기본값을 그대로 쓴다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FAQ_SECTION, MENTOR_FAQ } from "@/data/mentorApply";

const mockGet = vi.fn();

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mockGet(...args)),
    }),
  },
}));

const { default: MentorFaq } = await import(
  "@/components/mentorApply/MentorFaq"
);

function renderFaq() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MentorFaq />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("MentorFaq", () => {
  it("서버 문항과 카피로 그리고 공지에는 배지를 단다", async () => {
    mockGet.mockResolvedValue({
      items: [
        { question: "공지 질문", answer: "공지 답", is_notice: true },
        { question: "일반 질문", answer: "일반 답", is_notice: false },
      ],
      copy: [
        { copy_key: "faq.eyebrow", copy_value: "자주 묻는 질문" },
        { copy_key: "faq.title_lead", copy_value: "먼저 " },
        { copy_key: "faq.title_accent", copy_value: "확인하세요" },
      ],
    });

    renderFaq();

    expect(await screen.findByText("공지 질문")).toBeInTheDocument();
    expect(screen.getByText("일반 질문")).toBeInTheDocument();
    expect(screen.getByText("공지")).toBeInTheDocument();
    expect(screen.getByText("자주 묻는 질문")).toBeInTheDocument();
    expect(screen.getByText("확인하세요")).toBeInTheDocument();
    expect(screen.queryByText(MENTOR_FAQ[0]?.q ?? "")).not.toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith("mentor-apply/faq", {
      signal: expect.any(AbortSignal),
    });
  });

  it("카피는 키 단위로 기본값을 쓴다", async () => {
    mockGet.mockResolvedValue({
      items: [{ question: "Q", answer: "A", is_notice: false }],
      copy: [{ copy_key: "faq.eyebrow", copy_value: "바뀐 머리말" }],
    });

    renderFaq();

    expect(await screen.findByText("바뀐 머리말")).toBeInTheDocument();
    expect(screen.getByText(FAQ_SECTION.titleAccent)).toBeInTheDocument();
  });

  it("문항이 0행이면 기본 문항을 그대로 둔다", async () => {
    mockGet.mockResolvedValue({ items: [], copy: [] });

    renderFaq();

    expect(await screen.findByText(MENTOR_FAQ[0]?.q ?? "")).toBeInTheDocument();
    expect(screen.getByText(FAQ_SECTION.eyebrow)).toBeInTheDocument();
  });

  it("읽기가 실패하면 기본 문항과 카피로 남는다", async () => {
    mockGet.mockRejectedValue(new Error("network"));

    renderFaq();

    expect(await screen.findByText(MENTOR_FAQ[0]?.q ?? "")).toBeInTheDocument();
    expect(screen.getByText(FAQ_SECTION.eyebrow)).toBeInTheDocument();
  });
});
