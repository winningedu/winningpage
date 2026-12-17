// AdminTable 의 접근성 구조(헤더 scope, 로딩/빈 상태) 검증.
// 36개 config 가 공유하는 표라서 DOM 구조가 아니라 역할(role)로 단언한다.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AdminConfigTabs, AdminTable } from "@/pages/admin/shared/AdminEngine";

type Row = { id: string; title: string };

function renderTable(rows: Row[] = [{ id: "r1", title: "첫째" }]) {
  const config = {
    title: "테스트",
    table: "t",
    order: "id",
    columns: [{ key: "title", label: "이름" }],
    fields: [],
  };
  return render(
    <AdminTable
      config={config as never}
      rows={rows}
      page={1}
      setPage={() => {}}
      onEdit={() => {}}
      onDelete={() => {}}
    />,
  );
}

afterEach(cleanup);

describe("AdminTable 헤더", () => {
  test("모든 열 머리글이 scope=col 을 가진다", () => {
    renderTable();
    const headers = screen.getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual(["번호", "이름", "관리"]);
    for (const header of headers) {
      expect(header.getAttribute("scope")).toBe("col");
    }
  });
});

const CONFIG = {
  title: "테스트",
  table: "t",
  order: "id",
  columns: [{ key: "title", label: "이름" }],
  fields: [],
};

function makeRows(count: number, offset = 0): Row[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `r${offset + i + 1}`,
    title: `행${offset + i + 1}`,
  }));
}

describe("AdminTable 페이지 이동", () => {
  test("클라이언트 페이징: 현재 페이지를 표시하고 다음 버튼이 다음 페이지를 요청한다", () => {
    const setPage = vi.fn();
    render(
      <AdminTable
        config={CONFIG as never}
        rows={makeRows(25)}
        page={1}
        setPage={setPage}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(screen.getAllByRole("row")).toHaveLength(11);
    expect(
      screen
        .getByRole("button", { name: "1페이지" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      (screen.getByRole("button", { name: "이전 페이지" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    expect(setPage).toHaveBeenCalledTimes(1);
    const arg = setPage.mock.calls[0]?.[0];
    expect(typeof arg === "function" ? arg(1) : arg).toBe(2);
  });

  test("서버 페이징: 받은 행을 자르지 않고 totalCount 로 건수와 번호를 계산한다", () => {
    const setPage = vi.fn();
    render(
      <AdminTable
        config={{ ...CONFIG, serverPaginate: true } as never}
        rows={makeRows(10, 40)}
        page={5}
        setPage={setPage}
        totalCount={43000}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(screen.getAllByRole("row")).toHaveLength(11);
    expect(screen.getByText("43,000")).toBeTruthy();
    expect(screen.getByText("42960")).toBeTruthy();
    expect(screen.getByText("5 / 4,300 페이지")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "마지막 페이지" }));
    const arg = setPage.mock.calls[0]?.[0];
    expect(typeof arg === "function" ? arg(5) : arg).toBe(4300);
  });
});

describe("AdminConfigTabs", () => {
  test("탭은 링크로 렌더되고 활성 탭에만 aria-current=page 가 붙는다", () => {
    render(
      <MemoryRouter>
        <AdminConfigTabs
          tabs={[
            { key: "susi", label: "수시" },
            { key: "jungsi", label: "정시" },
          ]}
          activeKey="jungsi"
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("navigation", { name: "섹션 탭" })).toBeTruthy();
    const susi = screen.getByRole("link", { name: "수시" });
    const jungsi = screen.getByRole("link", { name: "정시" });
    expect(susi.getAttribute("href")).toBe("/admin/susi");
    expect(susi.getAttribute("aria-current")).toBeNull();
    expect(jungsi.getAttribute("aria-current")).toBe("page");
  });
});

describe("AdminTable 한글 줄바꿈", () => {
  test("표는 글자 단위가 아니라 단어 단위로 줄바꿈한다(break-keep)", () => {
    renderTable();
    expect(screen.getByRole("table").classList.contains("break-keep")).toBe(
      true,
    );
  });
});

describe("AdminTable 행 버튼 접근성 이름", () => {
  test("수정/삭제 아이콘 버튼이 이름을 가진다", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const rows = [{ id: "r1", title: "첫째" }];
    render(
      <AdminTable
        config={CONFIG as never}
        rows={rows}
        page={1}
        setPage={() => {}}
        onEdit={onEdit}
        onDelete={onDelete}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    expect(onEdit).toHaveBeenCalledWith(rows[0]);
    expect(onDelete).toHaveBeenCalledWith(rows[0]);
  });
});

describe("AdminTable 가독성", () => {
  const TYPED = {
    title: "결제 내역",
    table: "t",
    order: "id",
    columns: [
      { key: "amount", label: "금액", type: "money" },
      { key: "created_at", label: "등록일시", type: "datetime" },
    ],
    fields: [],
  };

  function renderTyped() {
    return render(
      <AdminTable
        config={TYPED as never}
        rows={[{ id: "r1", amount: 12000, created_at: "2026-11-26T01:02:03Z" }]}
        page={1}
        setPage={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );
  }

  test("표 스크롤 영역이 config.title 이름의 region 이다", () => {
    renderTyped();
    expect(screen.getByRole("region", { name: "결제 내역" })).toBeTruthy();
  });

  test("관리 열(머리글과 셀)은 오른쪽에 고정된다", () => {
    renderTyped();
    const header = screen.getByRole("columnheader", { name: "관리" });
    const cell = screen
      .getByRole("button", { name: "수정" })
      .closest("td") as HTMLElement;
    for (const el of [header, cell]) {
      expect(el.classList.contains("sticky")).toBe(true);
      expect(el.classList.contains("right-0")).toBe(true);
    }
  });

  test("금액 열은 머리글에 (원)을 적고 셀에는 숫자만 둔다", () => {
    renderTyped();
    expect(screen.getByRole("columnheader", { name: "금액(원)" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "12,000" })).toBeTruthy();
  });

  test("금액 열은 머리글과 셀 모두 오른쪽 정렬 고정폭 숫자다", () => {
    renderTyped();
    const header = screen.getByRole("columnheader", { name: "금액(원)" });
    const cell = screen.getByRole("cell", { name: /12,000/ });
    for (const el of [header, cell]) {
      expect(el.classList.contains("text-right")).toBe(true);
      expect(el.classList.contains("tabular-nums")).toBe(true);
    }
  });

  test("일시 열 셀은 줄바꿈하지 않는다", () => {
    renderTyped();
    const cell = screen.getByRole("cell", { name: /2026/ });
    expect(cell.classList.contains("whitespace-nowrap")).toBe(true);
  });
});

describe("AdminTable 줄 식별", () => {
  test("id 가 같아도 source 가 다른 두 줄은 따로 그린다(환불 처리 대장의 두 원천)", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AdminTable
        config={CONFIG as never}
        rows={
          [
            { id: 7, source: "request", title: "온라인 신청" },
            { id: 7, source: "manual", title: "수동처리" },
          ] as never
        }
        page={1}
        setPage={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(screen.getByText("온라인 신청")).toBeTruthy();
    expect(screen.getByText("수동처리")).toBeTruthy();
    expect(
      error.mock.calls.some((call) => String(call[0]).includes("same key")),
    ).toBe(false);
    error.mockRestore();
  });
});

describe("AdminTable 표 모양", () => {
  test("건수 줄은 흐린 글자이고 숫자만 강조색이다", () => {
    renderTable();
    const count = screen.getByText("1", { selector: "span.text-primary" });
    expect(count.parentElement?.textContent).toBe("전체 1건");
    expect(count.parentElement?.className).toContain(
      "font-medium text-muted-foreground",
    );
  });

  test("머리글 줄, 본문 줄, 관리 열의 선은 테두리 토큰이다", () => {
    renderTable();
    const [headerRow, bodyRow] = screen.getAllByRole("row");
    const header = screen.getByRole("columnheader", { name: "관리" });
    const cell = screen.getByRole("button", { name: "수정" }).closest("td");
    for (const el of [headerRow, bodyRow, header, cell]) {
      expect(el?.classList.contains("border-border")).toBe(true);
      expect(el?.className).not.toMatch(/border-gray-/);
    }
  });
});
