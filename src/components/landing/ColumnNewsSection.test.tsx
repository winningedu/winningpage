import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, test, vi } from "vitest";
import type { HomeColumnBox } from "@/components/landing/types";

vi.mock("@/config/site", () => ({
  site: {
    brandName: "스쿨멘토",
    // 게시판 이름과 홈 섹션 제목이 다를 때 섹션은 홈 섹션 제목을 쓴다.
    columnTitle: "교육칼럼",
    homeColumnTitle: "칼럼-교육청소식",
    logo: { horizontal: "/images/schoolmentor-logo.png" },
  },
}));

vi.mock("@/lib/board/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/board/hooks")>()),
  useColumnCategories: () => ["교육칼럼", "입시전략"],
}));

const { default: ColumnNewsSection } = await import(
  "@/components/landing/ColumnNewsSection"
);

const boxes: HomeColumnBox[] = [
  {
    id: "v1",
    kind: "video",
    title: "늦은 시작과 높은 꿈",
    date: "2026.10.05",
    category: "입시전략",
    thumbnailUrl: "https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg",
    videoId: "abcDEF12345",
    durationLabel: "12:40",
  },
  {
    id: "c1",
    kind: "column",
    title: "수시 전략 한눈에",
    date: "2026.10.03",
    category: "교육칼럼",
    thumbnailUrl: "https://img/c1.png",
  },
  { id: "c2", kind: "column", title: "썸네일 없는 글", date: "2026.10.01" },
  {
    id: "v2",
    kind: "video",
    title: "시간 없는 영상",
    date: "2026.09.30",
    videoId: "zzzDEF12345",
  },
];

function renderSection(
  props: Partial<{
    status: "loading" | "ready" | "error";
    boxes: HomeColumnBox[];
  }> = {},
) {
  return render(
    <MemoryRouter>
      <ColumnNewsSection status="ready" boxes={boxes} {...props} />
    </MemoryRouter>,
  );
}

describe("ColumnNewsSection 박스", () => {
  test("제목과 더 보기 링크와 박스 4개를 그린다", () => {
    renderSection();
    const region = screen.getByRole("region", { name: "칼럼-교육청소식" });
    expect(
      within(region).getByRole("heading", { name: "칼럼-교육청소식" }),
    ).toBeInTheDocument();
    expect(
      within(region).getByRole("link", { name: "칼럼-교육청소식 더 보기" }),
    ).toHaveAttribute("href", "/info/column");
    expect(within(region).getAllByRole("listitem")).toHaveLength(4);
  });

  test("칼럼 박스는 상세 글로 가는 링크이고 영상 박스는 재생 버튼이다", () => {
    renderSection();
    expect(
      screen.getByRole("link", { name: /수시 전략 한눈에/ }),
    ).toHaveAttribute("href", "/info/column/c1");
    expect(
      screen.getByRole("button", { name: "늦은 시작과 높은 꿈 영상 재생" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /늦은 시작/ })).toBeNull();
  });

  test("영상 박스는 재생 시간이 있을 때만 시간 칩을 보여준다", () => {
    renderSection();
    expect(screen.getByText("12:40")).toBeInTheDocument();
    const noTime = screen.getByRole("button", {
      name: "시간 없는 영상 영상 재생",
    });
    expect(within(noTime).queryByText(/^\d\d:\d\d$/)).toBeNull();
  });

  test("썸네일이 없으면 기본 이미지(로고)를 보여준다", () => {
    renderSection();
    const link = screen.getByRole("link", { name: /썸네일 없는 글/ });
    expect(within(link).getByAltText("")).toHaveAttribute(
      "src",
      "/images/schoolmentor-logo.png",
    );
  });

  test("영상 박스를 누르기 전에는 플레이어가 없고 누르면 팝업에 플레이어가 뜬다", async () => {
    renderSection();
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "늦은 시작과 높은 꿈 영상 재생" }),
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(document.querySelector("iframe")).toHaveAttribute(
      "src",
      expect.stringContaining("/embed/abcDEF12345"),
    );
  });
});

describe("ColumnNewsSection 카테고리 배지", () => {
  test("썸네일 왼쪽 위 배지에 글의 카테고리를 보여준다", () => {
    renderSection();
    const column = screen.getByRole("link", { name: /수시 전략 한눈에/ });
    expect(within(column).getByTestId("column-box-badge")).toHaveTextContent(
      "교육칼럼",
    );
    const video = screen.getByRole("button", {
      name: "늦은 시작과 높은 꿈 영상 재생",
    });
    expect(within(video).getByTestId("column-box-badge")).toHaveTextContent(
      "입시전략",
    );
  });

  test("카테고리가 없거나 관리 목록에 없으면 배지를 그리지 않는다", () => {
    renderSection({
      boxes: [
        {
          id: "x",
          kind: "column",
          title: "카테고리 없는 글",
          date: "2026.10.01",
        },
        {
          id: "y",
          kind: "column",
          title: "지워진 카테고리 글",
          date: "2026.10.01",
          category: "삭제된 칩",
        },
      ],
    });
    expect(screen.queryByTestId("column-box-badge")).toBeNull();
  });
});

describe("ColumnNewsSection 썸네일 틀", () => {
  test("박스의 썸네일은 4:3 이다", () => {
    renderSection();
    const link = screen.getByRole("link", { name: /수시 전략 한눈에/ });
    expect(within(link).getByAltText("").parentElement).toHaveClass(
      "aspect-4/3",
    );
  });
});

describe("ColumnNewsSection 상태", () => {
  test("글이 하나도 없으면 안내 문구를 보여준다", () => {
    renderSection({ boxes: [] });
    const empty = screen.getByText("작성된 글이 없어요");
    expect(empty.closest(".h-\\[18\\.19rem\\]")).not.toBeNull();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  test("불러오지 못하면 이 영역에만 오류 안내를 보여주고 제목은 남긴다", () => {
    renderSection({ status: "error", boxes: [] });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "글을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요",
    );
    expect(
      screen.getByRole("heading", { name: "칼럼-교육청소식" }),
    ).toBeInTheDocument();
  });

  test("불러오는 중에는 같은 크기의 빈 박스 4개를 busy 상태로 보여준다", () => {
    renderSection({ status: "loading", boxes: [] });
    const region = screen.getByRole("region", { name: "칼럼-교육청소식" });
    expect(region).toHaveAttribute("aria-busy", "true");
    const skeletons = within(region).getAllByTestId("column-box-skeleton");
    expect(skeletons).toHaveLength(4);
    for (const skeleton of skeletons) {
      expect(skeleton).toHaveClass("h-[18.19rem]");
      expect(skeleton.firstElementChild).toHaveClass("aspect-4/3");
    }
    expect(screen.queryByText("작성된 글이 없어요")).toBeNull();
  });
});
