import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/pages/admin/knowledge/bulk/xlsxDownload", () => ({
  downloadXlsx: vi.fn(),
}));

import BulkPanel from "@/pages/admin/knowledge/bulk/BulkPanel";
import { downloadXlsx } from "@/pages/admin/knowledge/bulk/xlsxDownload";
import { renderWithQuery } from "@/pages/admin/knowledge/testKit";

const config = {
  title: "위닝 수행 주제 DB",
  fields: [{ key: "title", label: "제목", type: "text" }],
  fixedValues: { knowledge_type: "topic_pattern" },
  defaults: {},
};

function renderPanel() {
  return renderWithQuery(
    <BulkPanel
      config={config}
      readRows={readRows}
      rowCount={2}
      onReload={() => {}}
    />,
  );
}

const readRows = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  readRows.mockResolvedValue([
    { id: "1", title: "가" },
    { id: "2", title: "나" },
  ]);
});

describe("BulkPanel", () => {
  test("엑셀 내려받기는 행 수를 이름에 담고, 누를 때 전체 행을 읽어 내려받는다", async () => {
    renderPanel();
    expect(readRows).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "엑셀 내려받기 (2행)" }),
    );
    await waitFor(() => expect(downloadXlsx).toHaveBeenCalledTimes(1));
    expect(readRows).toHaveBeenCalledTimes(1);
    expect(vi.mocked(downloadXlsx).mock.calls[0]?.[1]).toBe(
      "위닝 수행 주제 DB",
    );
  });

  test("내려받기 버튼은 Download 아이콘을 장식으로 단다", () => {
    renderPanel();
    const button = screen.getByRole("button", { name: "엑셀 내려받기 (2행)" });
    const icon = button.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
  });

  test("전체 행을 못 읽으면 내려받지 않고 이유를 보인다", async () => {
    readRows.mockRejectedValue(new Error("권한이 없습니다."));
    renderPanel();
    fireEvent.click(
      screen.getByRole("button", { name: "엑셀 내려받기 (2행)" }),
    );
    await screen.findByText("내려받지 못했습니다: 권한이 없습니다.");
    expect(downloadXlsx).not.toHaveBeenCalled();
  });

  test("파일 입력은 display none 이 아니라 sr-only 로 숨긴다", () => {
    renderPanel();
    const input = screen.getByLabelText("위닝 수행 주제 DB xlsx 파일 선택");
    expect(input.classList.contains("sr-only")).toBe(true);
    expect(input.classList.contains("hidden")).toBe(false);
  });

  test("엑셀 올리기 버튼이 파일 선택창을 연다", () => {
    renderPanel();
    const input = screen.getByLabelText(
      "위닝 수행 주제 DB xlsx 파일 선택",
    ) as HTMLInputElement;
    const click = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "엑셀 올리기" }));
    expect(click).toHaveBeenCalledTimes(1);
  });

  const pickFile = () => {
    const file = new File(["x"], "a.xlsx");
    Object.assign(file, { arrayBuffer: async () => new ArrayBuffer(0) });
    fireEvent.change(
      screen.getByLabelText("위닝 수행 주제 DB xlsx 파일 선택"),
      { target: { files: [file] } },
    );
  };
  const controls = () => [
    screen.getByLabelText("위닝 수행 주제 DB xlsx 파일 선택"),
    screen.getByRole("button", { name: "엑셀 올리기" }),
    screen.getByRole("button", { name: "엑셀 내려받기 (2행)" }),
  ];
  const disabled = () =>
    controls().map((element) => (element as HTMLButtonElement).disabled);

  test("파일을 고른 뒤 기존 자료를 읽는 동안 파일 고르기와 올리기를 막는다", async () => {
    readRows.mockReturnValue(new Promise(() => {}));
    renderPanel();
    pickFile();
    await waitFor(() => expect(disabled()).toEqual([true, true, true]));
  });

  test("기존 자료를 못 읽으면 다시 고를 수 있다", async () => {
    readRows.mockRejectedValue(new Error("권한이 없습니다."));
    renderPanel();
    pickFile();
    await screen.findByText("기존 자료를 읽지 못했습니다: 권한이 없습니다.");
    await waitFor(() => expect(disabled()).toEqual([false, false, false]));
  });
});
