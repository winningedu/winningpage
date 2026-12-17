import { describe, expect, test } from "vitest";
import type * as XLSX from "xlsx";
import {
  forceStringCellTypes,
  MAX_XLSX_CELL_LENGTH,
  TRUNCATION_MARKER,
  truncateIfNeeded,
} from "@/lib/xlsx/cells";

describe("forceStringCellTypes", () => {
  test("문자열 셀은 문자열 타입으로 고정하고 수식을 지운다", () => {
    const sheet: XLSX.WorkSheet = {
      "!ref": "A1:B1",
      A1: { t: "n", v: "=1+1", f: "1+1" },
      B1: { t: "n", v: 3 },
    };
    expect(forceStringCellTypes(sheet)).toBe(sheet);
    expect(sheet.A1).toEqual({ t: "s", v: "=1+1" });
    expect(sheet.B1).toEqual({ t: "n", v: 3 });
    expect(sheet["!ref"]).toBe("A1:B1");
  });
});

describe("truncateIfNeeded", () => {
  test("한도 이하 문자열과 숫자는 그대로다", () => {
    const cells: { id: number; originalLength: number }[] = [];
    const edge = "a".repeat(MAX_XLSX_CELL_LENGTH);
    expect(truncateIfNeeded(edge, { id: 1 }, cells)).toBe(edge);
    expect(truncateIfNeeded(5, { id: 1 }, cells)).toBe(5);
    expect(cells).toEqual([]);
  });
  test("한도를 넘으면 표시를 붙여 한도에 맞추고 위치를 기록한다", () => {
    const cells: { id: number; originalLength: number }[] = [];
    const long = "가".repeat(MAX_XLSX_CELL_LENGTH + 1);
    const out = String(truncateIfNeeded(long, { id: 7 }, cells));
    expect(out).toHaveLength(MAX_XLSX_CELL_LENGTH);
    expect(out.endsWith(TRUNCATION_MARKER)).toBe(true);
    expect(cells).toEqual([{ id: 7, originalLength: long.length }]);
  });
});
