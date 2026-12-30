// 사이드바와 드로어가 함께 쓰는 메뉴. 역할별 항목, 교사 카드, 현재 위치 강조, 승인 대기 배지를 검증한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
  },
}));

import type { ConsoleMe } from "@winning/shared/console/me.js";
import ConsoleNav from "@/pages/console/ConsoleNav";
import { ToastProvider } from "@/pages/console/Toast";
import { adminMe, homeroomMe, proxyMe } from "@/pages/console/testUtils";

function renderNav(
  me: ConsoleMe,
  props: {
    pendingCount?: number;
    activePath?: string;
    onNavigate?: () => void;
  } = {},
) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter>
          <ConsoleNav
            me={me}
            pendingCount={props.pendingCount ?? 0}
            activePath={props.activePath ?? "/teacher"}
            {...(props.onNavigate ? { onNavigate: props.onNavigate } : {})}
          />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const linkLabels = () =>
  screen.getAllByRole("link").map((a) => a.textContent?.replace(/\d+\+?$/, ""));

describe("ConsoleNav 긴 문구", () => {
  it("끊을 곳 없는 기관 이름, 선생님 이름, 아이디가 카드 밖으로 넘치지 않는다", () => {
    const long = "w".repeat(200);
    renderNav({
      ...homeroomMe,
      tenant: { ...homeroomMe.tenant, name: `t${long}` },
      teacher: {
        ...homeroomMe.teacher,
        name: `n${long}`,
        loginId: `i${long}`,
      } as NonNullable<ConsoleMe["teacher"]>,
    });

    expect(screen.getByText(`t${long}`).className).toContain("break-words");
    expect(screen.getByText(`n${long} 선생님`).className).toContain(
      "break-words",
    );
    expect(screen.getByText(`아이디 i${long}`).className).toContain(
      "break-all",
    );
  });
});

describe("ConsoleNav 담임 선생님", () => {
  it("담임 선생님 메뉴 항목만 순서대로 보여 준다", () => {
    renderNav(homeroomMe);

    expect(linkLabels()).toEqual([
      "대시보드",
      "학생 관리",
      "서비스별 현황표",
      "개인종합코칭",
      "입시 상담코칭",
      "미배정 목록",
      "학생조회-변경-이력",
      "마이페이지",
    ]);
    expect(screen.getByText("마이페이지(내 정보 및 설정)")).toBeTruthy();
    expect(screen.queryByText("기관 관리")).toBeNull();
  });

  it("선생님 카드에 기관, 이름, 역할, 주 담당 반, 아이디를 보여 준다", () => {
    renderNav(homeroomMe);

    expect(screen.getByText("한빛고등학교")).toBeTruthy();
    expect(screen.getByText("박지훈 선생님")).toBeTruthy();
    expect(screen.getByText("담임 선생님")).toBeTruthy();
    expect(screen.getByText("2학년 3반 담임 선생님")).toBeTruthy();
    expect(screen.getByText("아이디 SM26HB83K7MPQ2")).toBeTruthy();
  });

  it("프리미엄 기관의 담임은 프리미엄 컨설턴트로 부른다", () => {
    renderNav({
      ...homeroomMe,
      tenant: { ...homeroomMe.tenant, isPremium: true },
    });

    expect(screen.getByText("프리미엄 컨설턴트")).toBeTruthy();
    expect(screen.getByText("2학년 3반 프리미엄 컨설턴트")).toBeTruthy();
    expect(screen.queryByText(/담임 선생님/)).toBeNull();
  });

  it("학원 담임 선생님은 반을 고2 처럼 원래 학년 값으로 보여 준다", () => {
    renderNav({
      ...homeroomMe,
      tenant: { ...homeroomMe.tenant, orgType: "사기업" },
    });

    expect(screen.getByText("고2 3반 담임 선생님")).toBeTruthy();
  });

  it("학원 다학년 반 담임 선생님은 다학년으로 보여 준다", () => {
    renderNav({
      ...homeroomMe,
      tenant: { ...homeroomMe.tenant, orgType: "사기업" },
      classes: [
        { id: "c3", grade: null, name: "3", group: null, isPrimary: true },
      ],
    });

    expect(screen.getByText("다학년 3반 담임 선생님")).toBeTruthy();
  });
});

describe("ConsoleNav 전체 관리자와 본사 대행", () => {
  it("관리자 메뉴 항목을 순서대로 보여 준다", () => {
    renderNav(adminMe);

    expect(linkLabels()).toEqual([
      "대시보드",
      "학생 관리",
      "이용현황",
      "서비스별 현황표",
      "개인종합코칭",
      "입시 상담코칭",
      "학생불러오기-일괄설정",
      "미배정 목록",
      "학생조회-변경-이력",
      "선생님 정보 입력관리",
      "선생님 엑셀 일괄업로드",
      "선생님 계정 관리",
      "학교 정보",
      "마이페이지",
    ]);
    expect(screen.getByText("기관 관리")).toBeTruthy();
    expect(screen.getByText("최민정 선생님")).toBeTruthy();
    expect(screen.getByText("전체 관리자")).toBeTruthy();
    expect(screen.getByText("전체 관리 권한")).toBeTruthy();
    expect(screen.getByText("아이디 SM26HB83R4TXW9")).toBeTruthy();
  });

  it("본사 대행은 관리자 메뉴에 '본사 직원' 카드를 쓰고 아이디 줄이 없다", () => {
    renderNav(proxyMe);

    expect(screen.getByText("학교 정보")).toBeTruthy();
    expect(screen.getByText("본사 직원")).toBeTruthy();
    expect(screen.getByText("본사 대행")).toBeTruthy();
    expect(screen.queryByText(/아이디/)).toBeNull();
    // 결정 48: 본사 대행 중에는 마이페이지 메뉴를 숨긴다.
    expect(screen.queryByRole("link", { name: "마이페이지" })).toBeNull();
    expect(screen.queryByText("마이페이지(내 정보 및 설정)")).toBeNull();
  });
});

describe("ConsoleNav 자료함 메뉴", () => {
  const premium = (me: ConsoleMe): ConsoleMe => ({
    ...me,
    tenant: { ...me.tenant, isPremium: true },
  });
  const link = () => screen.queryByRole("link", { name: "자료함" });

  it("프리미엄 기관의 담임에게만 보인다", () => {
    renderNav(premium(homeroomMe));
    expect(link()?.getAttribute("href")).toBe("/teacher/materials");
  });

  it.each([
    ["프리미엄이 아닌 기관의 담임", homeroomMe],
    ["전체 관리자", premium(adminMe)],
    ["본사 대행", premium(proxyMe)],
  ])("%s 에게는 없다", (_label, me) => {
    renderNav(me);
    expect(link()).toBeNull();
  });
});

describe("ConsoleNav 학생 등록과 배치 메뉴", () => {
  const premium = (me: ConsoleMe): ConsoleMe => ({
    ...me,
    tenant: { ...me.tenant, isPremium: true },
  });
  const items = () =>
    ["미배정 목록", /학생조회-변경-이력/].map((name) =>
      screen.queryByRole("link", { name }),
    );

  it("프리미엄 컨설턴트에게는 묶음 제목과 항목이 모두 없다", () => {
    renderNav(premium(homeroomMe));
    expect(items()).toEqual([null, null]);
    expect(screen.queryByText("학생 등록과 배치")).toBeNull();
  });

  it.each([
    ["프리미엄이 아닌 기관의 담임", homeroomMe],
    ["프리미엄 기관의 전체 관리자", premium(adminMe)],
    ["프리미엄 기관의 본사 대행", premium(proxyMe)],
  ])("%s 에게는 그대로 보인다", (_label, me) => {
    renderNav(me);
    for (const item of items()) expect(item).not.toBeNull();
    expect(screen.getByText("학생 등록과 배치")).toBeTruthy();
  });
});

describe("ConsoleNav 기관 정보 메뉴 이름", () => {
  it.each(["학교", "학원", "캠퍼스"])(
    "기관 유형이 %s 이면 메뉴 이름은 기관 유형 뒤에 정보를 붙인다",
    (orgType) => {
      renderNav({ ...adminMe, tenant: { ...adminMe.tenant, orgType } });

      expect(
        screen.getByRole("link", { name: `${orgType} 정보` }),
      ).toBeTruthy();
      expect(screen.queryByText("내정보관리")).toBeNull();
    },
  );
});

describe("ConsoleNav 현재 위치와 배지", () => {
  it("가장 긴 접두사 항목만 현재 위치로 표시한다", () => {
    renderNav(adminMe, { activePath: "/teacher/teachers/excel" });

    const current = screen
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual([
      "선생님 엑셀 일괄업로드",
    ]);
  });

  it("/teacher 는 정확히 일치할 때만 대시보드를 강조한다", () => {
    renderNav(homeroomMe, { activePath: "/teacher/my" });

    expect(
      screen
        .getByRole("link", { name: "대시보드" })
        .getAttribute("aria-current"),
    ).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "마이페이지" })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("승인 대기 배지는 0이면 숨기고 100 이상이면 99+ 로 보여 준다", () => {
    const { unmount } = renderNav(homeroomMe, { pendingCount: 0 });
    const history = () =>
      screen.getByRole("link", { name: /학생조회-변경-이력/ });
    expect(within(history()).queryByText(/\d/)).toBeNull();
    unmount();

    renderNav(homeroomMe, { pendingCount: 7 });
    expect(within(history()).getByText("7")).toBeTruthy();
  });

  it("100 이상이면 99+", () => {
    renderNav(homeroomMe, { pendingCount: 100 });

    expect(screen.getByText("99+")).toBeTruthy();
  });

  it("항목을 누르면 onNavigate 를 부른다(드로어 닫기)", () => {
    const onNavigate = vi.fn();
    renderNav(homeroomMe, { onNavigate });

    fireEvent.click(screen.getByRole("link", { name: "학생 관리" }));

    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
