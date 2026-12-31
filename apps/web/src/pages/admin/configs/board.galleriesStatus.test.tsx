// 교육칼럼은 노출 여부를 상태(공개, 임시저장)로 부른다. 다른 메뉴의 문구는 그대로다.

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { boardConfigs } from "@/pages/admin/configs/board";
import { AdminForm, AdminTable } from "@/pages/admin/shared/AdminEngine";
import { csvBody } from "@/pages/admin/shared/csvExport";

/** 화면이 받는 모양 그대로 읽는다. */
const galleries = boardConfigs.galleries as unknown as {
  columns: { key: string }[];
  fields: { key: string }[];
};

const rows = [
  { id: "1", title: "공개 글", is_active: true },
  { id: "2", title: "임시 글", is_active: false },
];

function renderList(key: "galleries" | "notices") {
  render(
    <MemoryRouter>
      <AdminTable
        config={boardConfigs[key] as never}
        rows={rows}
        totalCount={rows.length}
        page={1}
        setPage={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />
    </MemoryRouter>,
  );
}

function renderStatusField(
  mode: "create" | "edit",
  options: { readOnly?: boolean; isActive?: boolean } = {},
) {
  render(
    <AdminForm
      config={
        {
          ...galleries,
          readOnly: options.readOnly,
          fields: galleries.fields.filter((field) => field.key === "is_active"),
        } as never
      }
      mode={mode}
      row={
        mode === "edit"
          ? ({ id: "1", is_active: options.isActive } as never)
          : null
      }
      onCancel={() => {}}
      onSave={() => {}}
      onUpload={(async () => null) as never}
      onRemoveFiles={() => {}}
    />,
  );
}

afterEach(cleanup);

describe("교육칼럼의 상태 표시", () => {
  it("목록은 상태 열에 공개와 임시저장을 보인다", () => {
    renderList("galleries");

    expect(
      screen.getByRole("columnheader", { name: "상태" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "공개" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "임시저장" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "미사용" })).toBeNull();
  });

  it("새 글의 상태는 공개가 골라져 있고 선택지는 공개, 임시저장이다", () => {
    renderStatusField("create");

    expect(screen.getByText("상태")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "공개" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "임시저장" })).not.toBeChecked();
  });

  it("보기 전용 화면도 임시저장으로 보인다", () => {
    renderStatusField("edit", { readOnly: true, isActive: false });

    expect(screen.getByText("임시저장")).toBeInTheDocument();
  });

  it("CSV 로 내보낼 때도 같은 말을 쓴다", () => {
    const column = galleries.columns.filter((item) => item.key === "is_active");

    expect(csvBody(rows, column)).toBe('"공개"\n"임시저장"');
  });

  it("공지사항은 예전 문구 그대로다", () => {
    renderList("notices");

    expect(
      screen.getByRole("columnheader", { name: "노출" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "사용" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "미사용" })).toBeInTheDocument();
  });
});
