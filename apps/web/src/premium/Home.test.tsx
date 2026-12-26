import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import board from "@/premium/art/board.svg";
import Home from "@/premium/Home";

const state = vi.hoisted(() => ({ signedIn: true }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: state.signedIn ? { user: { id: "u1" } } : null,
    isReady: true,
  }),
}));

function renderHome() {
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<p>로그인 화면</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const titles = () =>
  screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const card = (title: string) =>
  screen.getByRole("heading", { level: 3, name: title }).closest("li");

beforeEach(() => {
  state.signedIn = true;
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
    ["정기 리포트", "/premium/materials"],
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
