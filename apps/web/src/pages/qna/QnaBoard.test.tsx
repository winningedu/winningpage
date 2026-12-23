import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  userId: null as string | null,
  usageGuide: false,
  refresh: vi.fn(),
}));

vi.mock("@/config/site", async (importOriginal) => {
  const { site } = await importOriginal<typeof import("@/config/site")>();
  return {
    site: {
      ...site,
      features: {
        ...site.features,
        get usageGuide() {
          return mocks.usageGuide;
        },
      },
    },
  };
});

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { refreshSession: mocks.refresh } },
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: mocks.userId, isReady: true }),
}));

import { QNA_TITLE_MAX } from "@winning/shared/qna/posts.js";
import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import QnaBoard from "@/pages/qna/QnaBoard";

const ROWS = [
  {
    id: "p8",
    number: 8,
    kind: "usage",
    title: "리포트 PDF 저장이 안 돼요",
    locked: false,
    unpublished: false,
    authorName: "박*연",
    status: "answered",
    createdAt: "2026-11-30T03:00:00.000Z",
    isMine: false,
  },
  {
    id: "p7",
    number: 7,
    kind: "intro",
    title: "결제 환불 문의드려요",
    locked: true,
    unpublished: false,
    authorName: "이*희",
    status: "consulting",
    createdAt: "2026-11-29T03:00:00.000Z",
    isMine: false,
  },
  {
    id: "p6",
    number: 6,
    kind: "etc",
    title: "내가 쓴 비밀글",
    locked: true,
    unpublished: false,
    authorName: "김민준",
    status: "waiting",
    createdAt: "2026-11-28T03:00:00.000Z",
    isMine: true,
  },
  {
    id: "p5",
    number: 5,
    kind: "usage",
    title: "내가 미게시된 글",
    locked: false,
    unpublished: true,
    authorName: "김민준",
    status: "waiting",
    createdAt: "2026-11-27T03:00:00.000Z",
    isMine: true,
  },
];

function respond(items: unknown[], total = items.length) {
  mocks.get.mockReturnValue({
    json: async () => ({ items, total, page: 1, pageSize: 10 }),
  });
}

function lastSearchParams() {
  const call = mocks.get.mock.calls.at(-1);
  return call?.[1]?.searchParams;
}

function renderBoard() {
  render(
    <QueryTestProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={["/online-inquiry"]}>
          <Routes>
            <Route path="/online-inquiry" element={<QnaBoard />} />
            <Route path="/online-inquiry/write" element={<p>글쓰기 화면</p>} />
            <Route path="/online-inquiry/:id" element={<p>글 보기 화면</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryTestProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.userId = null;
  mocks.usageGuide = false;
});

describe("QnaBoard 목록", () => {
  test("번호, 유형, 제목, 작성자, 등록일, 상태를 그리고 첫 쪽을 읽는다", async () => {
    respond(ROWS);
    renderBoard();

    const row = (await screen.findByText("리포트 PDF 저장이 안 돼요")).closest(
      "li",
    ) as HTMLElement;
    expect(within(row).getByText("8")).toBeInTheDocument();
    expect(within(row).getByText("이용 문의")).toBeInTheDocument();
    expect(within(row).getByText("박*연")).toBeInTheDocument();
    expect(within(row).getByText("2026-11-30")).toBeInTheDocument();
    expect(within(row).getByText("답변완료")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("qna/posts", {
      searchParams: { page: "1", mine: "false" },
      signal: expect.any(AbortSignal),
    });
  });

  test("유형, 작성자, 날짜, 상태는 제목과 떨어진 한 묶음이다", async () => {
    respond(ROWS);
    renderBoard();

    const title = await screen.findByText("리포트 PDF 저장이 안 돼요");
    const row = title.closest("li") as HTMLElement;
    const group = within(row).getByText("이용 문의")
      .parentElement as HTMLElement;
    expect(within(group).getByText("박*연")).toBeInTheDocument();
    expect(within(group).getByText("2026-11-30")).toBeInTheDocument();
    expect(within(group).getByText("답변완료")).toBeInTheDocument();
    expect(group).not.toContainElement(title);
  });

  test("미게시 글은 제목 앞에 [미게시] 를 붙이고 공개 글에는 붙이지 않는다", async () => {
    respond(ROWS);
    renderBoard();

    const mine = (await screen.findByText("내가 미게시된 글")).closest(
      "li",
    ) as HTMLElement;
    expect(within(mine).getByText("[미게시]")).toBeInTheDocument();
    const open = screen
      .getByText("리포트 PDF 저장이 안 돼요")
      .closest("li") as HTMLElement;
    expect(within(open).queryByText("[미게시]")).toBeNull();
  });

  test("비밀글은 자물쇠(대체 텍스트 비밀글)와 실제 제목을 보인다", async () => {
    respond(ROWS);
    renderBoard();

    const row = (await screen.findByText("결제 환불 문의드려요")).closest(
      "li",
    ) as HTMLElement;
    expect(
      within(row).getByRole("img", { name: "비밀글" }),
    ).toBeInTheDocument();
    expect(within(row).getByText("상담중")).toBeInTheDocument();
  });

  test("남의 잠긴 글을 누르면 토스트만 보이고 이동하지 않는다", async () => {
    respond(ROWS);
    renderBoard();

    fireEvent.click(await screen.findByText("결제 환불 문의드려요"));

    expect(
      await screen.findByText("비밀글은 작성자와 관리자만 볼 수 있어요."),
    ).toBeInTheDocument();
    expect(screen.queryByText("글 보기 화면")).toBeNull();
  });

  test("본인 잠긴 글과 공개 글은 글 보기로 간다", async () => {
    respond(ROWS);
    renderBoard();

    fireEvent.click(await screen.findByText("내가 쓴 비밀글"));

    expect(await screen.findByText("글 보기 화면")).toBeInTheDocument();
  });

  test("목록 아래 작성자 가림과 비밀글 안내를 보인다", async () => {
    respond(ROWS);
    renderBoard();

    expect(
      await screen.findByText(
        "작성자 이름은 일부를 가려 보여 줘요. 비밀글은 작성자와 관리자만 열 수 있어요.",
      ),
    ).toBeInTheDocument();
  });

  test("글이 없으면 빈 문구를 보인다", async () => {
    respond([]);
    renderBoard();

    expect(
      await screen.findByText("등록된 문의가 없어요."),
    ).toBeInTheDocument();
  });

  test("유형 탭을 누르면 그 유형을 첫 쪽부터 읽는다", async () => {
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    fireEvent.click(screen.getByRole("button", { name: "도입 문의" }));

    await vi.waitFor(() =>
      expect(lastSearchParams()).toEqual({
        page: "1",
        mine: "false",
        kind: "intro",
      }),
    );
  });

  test("제목 검색은 제출할 때 q 로 보낸다", async () => {
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    const input = screen.getByRole("textbox", { name: "문의 제목 검색" });
    fireEvent.change(input, { target: { value: "  영수증 " } });
    fireEvent.submit(input.closest("form") as HTMLFormElement);

    await vi.waitFor(() =>
      expect(lastSearchParams()).toEqual({
        page: "1",
        mine: "false",
        q: "영수증",
      }),
    );
  });

  test("검색 칸은 계약의 검색어 상한까지만 받는다", async () => {
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    expect(
      screen.getByRole("textbox", { name: "문의 제목 검색" }),
    ).toHaveAttribute("maxlength", String(QNA_TITLE_MAX));
  });

  test("목록을 읽지 못하면 한 줄 안내를 보인다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 500,
          code: "INTERNAL_ERROR",
          detail: "문의 글을 불러오지 못했어요.",
        });
      },
    });
    renderBoard();

    expect(
      await screen.findByText("문의 글을 불러오지 못했어요."),
    ).toBeInTheDocument();
    expect(screen.queryByText("등록된 문의가 없어요.")).toBeNull();
  });

  test("쪽 번호를 누르면 그 쪽을 읽는다", async () => {
    respond(ROWS, 25);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    fireEvent.click(screen.getByRole("button", { name: "2" }));

    await vi.waitFor(() =>
      expect(lastSearchParams()).toEqual({ page: "2", mine: "false" }),
    );
  });
});

describe("QnaBoard 비회원과 회원", () => {
  test("비회원은 내 문의 탭이 없고, 글쓰기를 누르면 로그인 안내 대화상자가 뜬다", async () => {
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    expect(screen.queryByRole("button", { name: "내 문의" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "문의 글쓰기" }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("로그인한 회원만 문의를 남길 수 있어요"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "공개된 문의와 답변은 로그인하지 않아도 볼 수 있어요. 바로 상담이 필요하면 카카오톡 문의하기를 이용해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "로그인" }),
    ).toHaveAttribute("href", "/login?redirect=%2Fonline-inquiry%2Fwrite");
  });

  test("회원은 글쓰기로 바로 가고, 내 문의 탭은 mine 으로 읽는다", async () => {
    mocks.userId = "u1";
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    fireEvent.click(screen.getByRole("button", { name: "내 문의" }));
    await vi.waitFor(() =>
      expect(lastSearchParams()).toEqual({ page: "1", mine: "true" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "문의 글쓰기" }));
    expect(await screen.findByText("글쓰기 화면")).toBeInTheDocument();
  });
});

// 스쿨멘토 비회원은 기존 이용안내 도입 문의 폼으로 문의한다(위닝 회신 3번). 위닝은 카카오톡 안내만.
describe("QnaBoard 이용안내 안내 줄", () => {
  const LINE = "회원이 아닌 기관은 이용안내에서 도입 문의를 남길 수 있어요.";

  test("이용안내가 있는 사이트(스쿨멘토)의 비회원에게 안내 한 줄과 /usage-guide 링크를 보인다", async () => {
    mocks.usageGuide = true;
    respond(ROWS);
    renderBoard();

    expect(
      await screen.findByText(
        (_, node) => node?.tagName === "P" && node.textContent === LINE,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "이용안내" })).toHaveAttribute(
      "href",
      "/usage-guide",
    );
  });

  test("회원에게는 보이지 않는다", async () => {
    mocks.usageGuide = true;
    mocks.userId = "u1";
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    expect(
      screen.queryByText(
        (_, node) => node?.tagName === "P" && node.textContent === LINE,
      ),
    ).toBeNull();
  });

  test("이용안내가 없는 사이트(위닝)는 보이지 않는다", async () => {
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");

    expect(
      screen.queryByText(
        (_, node) => node?.tagName === "P" && node.textContent === LINE,
      ),
    ).toBeNull();
  });
});

// "내 문의" 는 서버가 회원을 못 풀면 401 이다(검토 14 N3). 화면은 세션을 갱신하고 한 번 더 부른다.
describe("QnaBoard 내 문의 401", () => {
  test("세션을 갱신하고 다시 불러 내 글을 보인다", async () => {
    mocks.userId = "u1";
    respond(ROWS);
    renderBoard();
    await screen.findByText("리포트 PDF 저장이 안 돼요");
    let calls = 0;
    mocks.get.mockImplementation(() => ({
      json: async () => {
        calls += 1;
        if (calls === 1)
          throw new ApiError({
            status: 401,
            code: "unauthenticated",
            detail: "x",
          });
        return { items: [ROWS[2]], total: 1, page: 1, pageSize: 10 };
      },
    }));

    fireEvent.click(screen.getByRole("button", { name: "내 문의" }));

    expect(await screen.findByText("내가 쓴 비밀글")).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.queryByText("리포트 PDF 저장이 안 돼요")).toBeNull(),
    );
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});
