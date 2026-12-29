import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import board from "@/premium/art/board.svg";
import Home from "@/premium/Home";

const state = vi.hoisted(() => ({
  signedIn: true,
  status: "member",
  // 보는 사람의 기관(본인과 승인된 연결 상대).
  tenantIds: [] as string[],
  rows: {} as Record<string, unknown[]>,
  failing: [] as string[],
  held: {} as Record<string, Promise<void>>,
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: state.signedIn ? { user: { id: "u1" } } : null,
    isReady: true,
  }),
}));

vi.mock("@/premium/api", () => ({
  usePremiumAccess: () => ({ data: { status: state.status } }),
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/site/siteApi.testkit")).siteApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    state,
  ),
);

vi.mock("@/lib/products", () => ({
  useMatchedTenantIds: () => ({ ids: state.tenantIds }),
}));

function renderHome() {
  render(
    <QueryTestProvider>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<p>로그인 화면</p>} />
        </Routes>
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

function helper(name: string, fields: Record<string, unknown> = {}) {
  return {
    id: name,
    name,
    description: null,
    link: "https://example.com",
    icon_image_url: null,
    tenant_id: null,
    tenant_ids: ["t-a"],
    ...fields,
  };
}

const HELPER_ROW = "진로와 학습 도우미";
const helperHeading = () =>
  screen.findByRole("heading", { level: 2, name: HELPER_ROW });

const titles = () =>
  screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const card = (title: string) =>
  screen.getByRole("heading", { level: 3, name: title }).closest("li");

beforeEach(() => {
  state.signedIn = true;
  state.status = "member";
  state.tenantIds = ["t-a"];
  state.rows = {};
  state.failing = [];
  state.held = {};
});

describe("프리미엄 홈", () => {
  it("네 줄에 12칸을 정해진 순서로 놓는다(HOME-001)", () => {
    renderHome();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
    ).toEqual([
      "학생 서비스 메뉴",
      "멘토와 함께",
      "코칭과 현황",
      "리포트와 게시판",
    ]);
    expect(titles()).toEqual([
      "학습진단",
      "목표관리",
      "성장설계",
      "수행평가",
      "심화탐구",
      "자기평가",
      "실시간학습코칭",
      "학습코칭 종합현황표",
      "MY서비스",
      "정기 리포트",
      "옵션 서비스(해당학생)",
      "게시판",
    ]);
    for (const list of screen.getAllByRole("list")) {
      expect(list.children).toHaveLength(3);
      expect(list.querySelectorAll("img")).toHaveLength(3);
    }
  });

  it.each([
    ["학습진단", "/app/learning-diagnosis/survey"],
    ["목표관리", "/app/goal"],
    ["성장설계", "/app/growth"],
    ["수행평가", "/app/performance"],
    ["심화탐구", "/app/inquiry"],
    ["자기평가", "/app/selfeval"],
    ["학습코칭 종합현황표", "/premium/overview"],
    ["MY서비스", "/premium/my"],
    ["정기 리포트", "/premium/reports"],
    ["옵션 서비스(해당학생)", "/premium/materials"],
    ["게시판", "/info/column"],
  ])("%s 칸은 %s 로 간다", (title, to) => {
    renderHome();
    expect(card(title)?.querySelector("a")).toHaveAttribute("href", to);
  });

  it.each([["실시간학습코칭", "1월 중순에 열려요"]])(
    "%s 칸은 '%s' 로 보이고 눌리지 않는다",
    (title, note) => {
      renderHome();
      expect(card(title)).toHaveTextContent(note);
      expect(card(title)?.querySelector("a, button")).toBeNull();
    },
  );

  it("컨설턴트는 게시판 칸만 눌린다", () => {
    state.status = "console";
    renderHome();
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/info/column"]);
    expect(card("게시판")).not.toHaveTextContent("컨설턴트 관리에서 이용해요");
    expect(screen.queryAllByText("컨설턴트 관리에서 이용해요")).toHaveLength(
      10,
    );
    expect(card("실시간학습코칭")).toHaveTextContent("1월 중순에 열려요");
    expect(titles()).toHaveLength(12);
  });

  it("학생에게는 컨설턴트 안내가 없다", () => {
    renderHome();
    expect(screen.queryByText("컨설턴트 관리에서 이용해요")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(11);
  });

  it("게시판 칸의 문구와 이미지는 고정이고 설정 단추가 없다(HOME-002)", () => {
    renderHome();
    expect(card("게시판")).toHaveTextContent(
      "위닝에듀 교육칼럼입시 정보, 학습법",
    );
    expect(card("게시판")?.querySelector("img")).toHaveAttribute("src", board);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("휴대폰 1열, 태블릿 2열, PC 3열이다(COM-014)", () => {
    renderHome();
    for (const list of screen.getAllByRole("list")) {
      expect(list).toHaveClass(
        "grid-cols-1",
        "md:grid-cols-2",
        "lg:grid-cols-3",
      );
    }
  });

  it("화면의 글은 해요체다", () => {
    renderHome();
    expect(document.body.textContent).not.toMatch(/니다/);
  });

  it("로그인하지 않으면 로그인 화면으로 보낸다", () => {
    state.signedIn = false;
    renderHome();
    expect(screen.getByText("로그인 화면")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
  });
});

describe("프리미엄 홈의 도우미 줄", () => {
  it("12칸 아래에 핵심 서비스 카드 줄을 같은 그리드로 놓는다", async () => {
    state.rows.program_categories = [helper("나의대학찾기")];
    renderHome();

    const heading = await helperHeading();
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings).toHaveLength(5);
    expect(headings.at(-1)).toBe(heading);
    expect(titles().at(-1)).toBe("나의대학찾기");
    expect(screen.getAllByRole("list").at(-1)).toHaveClass(
      "grid-cols-1",
      "md:grid-cols-2",
      "lg:grid-cols-3",
    );
  });

  const HQ = "00000000-0000-0000-0000-000000000000";

  it("내 기관을 직접 고른 카드만 서버가 준 순서대로 보인다", async () => {
    state.tenantIds = ["t-a", "t-c"];
    state.rows.program_categories = [
      helper("공통", { tenant_ids: null }),
      helper("빈 대상", { tenant_ids: [] }),
      helper("본사만", { tenant_ids: [HQ] }),
      helper("다른 기관", { tenant_ids: ["t-b"] }),
      helper("내 기관"),
      helper("본사와 내 기관", { tenant_ids: [HQ, "t-c"] }),
      // 옛 필드 tenant_id 는 tenant_ids 가 없을 때만 본다.
      helper("옛 내 기관", { tenant_ids: null, tenant_id: "t-a" }),
      helper("옛 다른 기관", { tenant_ids: null, tenant_id: "t-b" }),
      helper("새 필드 우선", { tenant_ids: ["t-b"], tenant_id: "t-a" }),
      helper("내 기관 둘째"),
      helper("내 기관 셋째"),
    ];
    renderHome();

    await helperHeading();
    expect(titles().slice(12)).toEqual([
      "내 기관",
      "본사와 내 기관",
      "옛 내 기관",
      "내 기관 둘째",
      "내 기관 셋째",
    ]);
  });

  it.each(["카드 없음", "읽는 중", "읽기 실패"])(
    "%s 이면 줄을 그리지 않고 12칸은 그대로다",
    async (situation) => {
      if (situation !== "카드 없음") {
        state.rows.program_categories = [helper("나의대학찾기")];
      }
      if (situation === "읽는 중") {
        state.held.program_categories = new Promise(() => {});
      }
      if (situation === "읽기 실패") state.failing = ["program_categories"];
      renderHome();

      // 조회가 끝날 틈을 준다.
      await new Promise((done) => setTimeout(done, 20));
      expect(screen.queryByRole("heading", { name: HELPER_ROW })).toBeNull();
      expect(titles()).toHaveLength(12);
      expect(screen.getAllByRole("list")).toHaveLength(4);
    },
  );

  it("칸에 이름, 설명의 줄바꿈, 장식 그림을 보이고 그림이 없으면 자리도 없다", async () => {
    state.rows.program_categories = [
      helper("그림 있음", {
        description: "첫 줄\n둘째 줄",
        icon_image_url: "https://img.example.com/a.png",
      }),
      helper("그림 없음"),
    ];
    renderHome();
    await helperHeading();

    const description = card("그림 있음")?.querySelector("p");
    expect(description?.textContent).toBe("첫 줄\n둘째 줄");
    expect(description).toHaveClass("whitespace-pre-line");
    const image = card("그림 있음")?.querySelector("img");
    expect(image).toHaveAttribute("src", "https://img.example.com/a.png");
    expect(image).toHaveAttribute("alt", "");
    expect(card("그림 없음")?.querySelector("img")).toBeNull();
  });

  it.each(["https://example.com/univ", "http://example.com/subject"])(
    "%s 는 새 창으로 열고 이름으로 새 창임을 알린다",
    async (link) => {
      state.rows.program_categories = [helper("나의대학찾기", { link })];
      renderHome();
      await helperHeading();

      const anchor = screen.getByRole("link", { name: /나의대학찾기.*새 창/ });
      expect(anchor).toHaveAttribute("href", link);
      expect(anchor).toHaveAttribute("target", "_blank");
      expect(anchor).toHaveAttribute("rel", "noopener noreferrer");
      expect(card("나의대학찾기")).not.toHaveTextContent("준비 중이에요");
    },
  );

  it("/ 로 시작하는 내부 주소는 같은 창에서 연다", async () => {
    state.rows.program_categories = [
      helper("내부 메뉴", { link: "/info/column" }),
    ];
    renderHome();
    await helperHeading();

    const anchor = card("내부 메뉴")?.querySelector("a");
    expect(anchor).toHaveAttribute("href", "/info/column");
    expect(anchor).not.toHaveAttribute("target");
    expect(anchor).not.toHaveTextContent("새 창");
  });

  it.each([
    null,
    "",
    "/services",
    "javascript:alert(1)",
    "//example.com",
    "/\\example.com",
    "example.com",
    "mailto:a@example.com",
  ])("주소가 %j 이면 누를 수 없고 준비 중이에요", async (link) => {
    state.rows.program_categories = [helper("미정", { link })];
    renderHome();
    await helperHeading();

    expect(card("미정")?.querySelector("a, button")).toBeNull();
    expect(card("미정")).toHaveTextContent("준비 중이에요");
  });

  it("컨설턴트도 카드가 있으면 누를 수 있고 컨설턴트 안내는 없다", async () => {
    state.status = "console";
    state.rows.program_categories = [helper("나의대학찾기")];
    renderHome();
    await helperHeading();

    expect(card("나의대학찾기")?.querySelector("a")).toHaveAttribute(
      "href",
      "https://example.com",
    );
    expect(card("나의대학찾기")).not.toHaveTextContent(
      "컨설턴트 관리에서 이용해요",
    );
  });

  it("주소 앞뒤의 공백은 본사이트처럼 버린다", async () => {
    state.rows.program_categories = [
      helper("나의대학찾기", { link: " https://example.com/univ " }),
    ];
    renderHome();
    await helperHeading();

    expect(card("나의대학찾기")?.querySelector("a")).toHaveAttribute(
      "href",
      "https://example.com/univ",
    );
  });
});
