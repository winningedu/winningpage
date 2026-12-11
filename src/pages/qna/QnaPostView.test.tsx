import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  delete: vi.fn(),
  post: null as unknown,
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get, delete: mocks.delete },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import QnaPostView from "@/pages/qna/QnaPostView";

const PUBLIC_POST = {
  id: "p8",
  number: 8,
  kind: "usage",
  title: "리포트 PDF 저장이 안 돼요",
  body: "PDF 저장을 누르면\n아무 반응이 없어요.",
  isSecret: false,
  authorName: "박*연",
  status: "answered",
  createdAt: "2026-11-30T03:00:00.000Z",
  isMine: false,
  answer: {
    body: "팝업 차단을 해제해 주세요.",
    answeredAt: "2026-11-30T05:00:00.000Z",
  },
  own: null,
};

const MY_POST = {
  id: "p7",
  number: 7,
  kind: "usage",
  title: "이용권 결제 영수증 재발급 문의",
  body: "영수증을 다시 받고 싶어요.",
  isSecret: true,
  authorName: "김민준",
  status: "waiting",
  createdAt: "2026-11-29T03:00:00.000Z",
  isMine: true,
  answer: null,
  attachments: [
    {
      id: "a1",
      originalName: "결제내역_캡처.png",
      mime: "image/png",
      byteSize: 1200,
    },
  ],
  own: { authorOrg: null, intro: null, redacted: false },
};

const LOCKED_TEXT =
  "답변이 등록된 글은 수정하거나 삭제할 수 없어요. 더 궁금한 점은 새 글로 남겨 주세요.";
const REDACTED_TEXT = "관리자가 개인정보를 가린 글은 수정할 수 없어요.";

beforeEach(() => {
  mocks.get.mockReset();
  mocks.delete.mockReset();
  mocks.get.mockImplementation((path: string) => ({
    json: async () => {
      if (path === "qna/attachments/a1")
        return { url: "https://files.test/a1" };
      if (mocks.post instanceof Error) throw mocks.post;
      return mocks.post;
    },
  }));
  mocks.delete.mockResolvedValue(new Response(null, { status: 204 }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderView(id = "p7") {
  render(
    <QueryTestProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/online-inquiry/${id}`]}>
          <Routes>
            <Route path="/online-inquiry" element={<p>목록 화면</p>} />
            <Route path="/online-inquiry/:id" element={<QnaPostView />} />
            <Route path="/online-inquiry/:id/edit" element={<p>수정 화면</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryTestProvider>,
  );
}

describe("QnaPostView 공개 글", () => {
  test("질문과 답변(사이트명 고객센터, 일시)을 일반 텍스트로 보이고 첨부 칸과 수정 버튼은 없다", async () => {
    mocks.post = PUBLIC_POST;
    renderView("p8");

    expect(
      await screen.findByRole("heading", { name: "리포트 PDF 저장이 안 돼요" }),
    ).toBeInTheDocument();
    expect(screen.getByText("이용 문의")).toBeInTheDocument();
    expect(screen.getByText("박*연")).toBeInTheDocument();
    expect(screen.getByText("답변완료")).toBeInTheDocument();
    const body = screen.getByText(/PDF 저장을 누르면/);
    expect(body).toHaveClass("whitespace-pre-wrap");
    expect(body.textContent).toBe("PDF 저장을 누르면\n아무 반응이 없어요.");
    expect(
      screen.getByText("위닝에듀 고객센터, 2026-11-30"),
    ).toBeInTheDocument();
    expect(screen.getByText("팝업 차단을 해제해 주세요.")).toBeInTheDocument();
    expect(screen.queryByText("첨부")).toBeNull();
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
    expect(screen.queryByText(LOCKED_TEXT)).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith("qna/posts/p8", {
      signal: expect.any(AbortSignal),
    });
  });

  test("없거나 볼 수 없는 글(404)은 안내와 목록으로를 보인다", async () => {
    mocks.post = new ApiError({ status: 404, code: "not_found", detail: "x" });
    renderView("p9");

    expect(await screen.findByText("글을 찾을 수 없어요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "목록으로" })).toHaveAttribute(
      "href",
      "/online-inquiry",
    );
  });
});

describe("QnaPostView 본인 글", () => {
  test("비밀글 배지, 첨부와 내려받기 안내, 답변 전 안내, 수정과 삭제를 보인다", async () => {
    mocks.post = MY_POST;
    renderView();

    expect(
      await screen.findByText("비밀글: 작성자와 관리자만 볼 수 있어요"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "작성자와 관리자만 내려받을 수 있어요. 내려받을 때마다 권한을 확인해요.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "아직 답변이 없어요. 답변이 등록되면 알림톡으로 알려 드려요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "수정" })).toHaveAttribute(
      "href",
      "/online-inquiry/p7/edit",
    );
    expect(screen.getByRole("button", { name: "삭제" })).toBeInTheDocument();
  });

  test("첨부를 누르면 그때 서명 URL 을 받아 연다", async () => {
    mocks.post = MY_POST;
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    renderView();

    fireEvent.click(
      await screen.findByRole("button", { name: /결제내역_캡처.png/ }),
    );

    await vi.waitFor(() => expect(click).toHaveBeenCalled());
    expect(mocks.get).toHaveBeenCalledWith("qna/attachments/a1");
    expect((click.mock.contexts[0] as HTMLAnchorElement).href).toBe(
      "https://files.test/a1",
    );
  });

  test("삭제는 확인 대화상자 뒤에 지우고 목록으로 간다", async () => {
    mocks.post = MY_POST;
    renderView();

    fireEvent.click(await screen.findByRole("button", { name: "삭제" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByText("삭제하면 되돌릴 수 없어요."),
    ).toBeInTheDocument();
    expect(mocks.delete).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "삭제" }));

    expect(await screen.findByText("목록 화면")).toBeInTheDocument();
    expect(mocks.delete).toHaveBeenCalledWith("qna/posts/p7");
  });

  test.each([
    [
      "답변이 있음",
      {
        status: "answered",
        answer: { body: "답", answeredAt: "2026-11-30T05:00:00.000Z" },
      },
    ],
    ["도입 문의가 상담중", { kind: "intro", status: "consulting" }],
  ])("%s 이면 버튼 대신 수정, 삭제 불가 안내를 보인다", async (_, patch) => {
    mocks.post = { ...MY_POST, ...patch };
    renderView();

    expect(await screen.findByText(LOCKED_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "삭제" })).toBeNull();
    expect(screen.queryByRole("link", { name: "수정" })).toBeNull();
  });

  test("관리자가 가린 글은 답변 전이면 삭제만 두고 가린 글 안내를 보인다", async () => {
    mocks.post = {
      ...MY_POST,
      own: { authorOrg: null, intro: null, redacted: true },
    };
    renderView();

    expect(await screen.findByText(REDACTED_TEXT)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "삭제" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "수정" })).toBeNull();
    expect(screen.queryByText(LOCKED_TEXT)).toBeNull();
  });

  test("공개 본인 글은 비밀글 배지와 내려받기 안내가 없다", async () => {
    mocks.post = { ...MY_POST, isSecret: false };
    renderView();

    expect(await screen.findByText("결제내역_캡처.png")).toBeInTheDocument();
    expect(
      screen.queryByText("비밀글: 작성자와 관리자만 볼 수 있어요"),
    ).toBeNull();
    expect(
      screen.queryByText(
        "작성자와 관리자만 내려받을 수 있어요. 내려받을 때마다 권한을 확인해요.",
      ),
    ).toBeNull();
  });
});
