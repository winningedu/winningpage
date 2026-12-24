// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";
import * as XLSX from "xlsx";
import { pad2, triggerXlsxDownload } from "@/lib/xlsx/download";
import { blobBytes, zipEntryMethod } from "@/lib/xlsx/testUtils";

afterEach(() => vi.restoreAllMocks());

describe("pad2", () => {
  test("두 자리로 채운다", () => {
    expect(pad2(3)).toBe("03");
    expect(pad2(12)).toBe("12");
  });
});

describe("triggerXlsxDownload", () => {
  test("파일명을 건 앵커를 눌렀다가 지우고 URL 을 해제한다", () => {
    URL.createObjectURL = vi.fn(() => "blob:xlsx");
    URL.revokeObjectURL = vi.fn();
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([["a"]]),
      "s",
    );

    triggerXlsxDownload(workbook, "파일.xlsx");

    expect(clicked).toEqual(["파일.xlsx"]);
    expect(document.querySelector("a")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:xlsx");
  });

  test("시트를 압축해서 담고 같은 행이 다시 읽힌다", async () => {
    const create = vi.fn((_blob: Blob) => "blob:xlsx");
    URL.createObjectURL = create as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const rows = Array.from({ length: 200 }, () => ["같은 값", 1]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), "s");

    triggerXlsxDownload(workbook, "파일.xlsx");

    const bytes = await blobBytes(create.mock.calls[0]?.[0] as Blob);
    expect(zipEntryMethod(bytes, "xl/worksheets/sheet1.xml")).toBe(8);
    const read = XLSX.read(bytes, { type: "array" });
    expect(
      XLSX.utils.sheet_to_json(read.Sheets.s as XLSX.WorkSheet, { header: 1 }),
    ).toEqual(rows);
  });
});
