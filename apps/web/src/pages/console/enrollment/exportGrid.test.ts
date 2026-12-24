// @vitest-environment jsdom
// W7 엑셀 출력 표. 집계값만 담고(교 #40) 이름 칸의 수식 문자는 글자로 막는다.

import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

const siteState = vi.hoisted(() => ({ brandName: "위닝에듀" }));
vi.mock("@/config/site", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/site")>();
  return {
    ...actual,
    get site() {
      return { ...actual.site, brandName: siteState.brandName };
    },
  };
});

import { blobBytes, zipEntryMethod } from "@/lib/xlsx/testUtils";
import { gradeLabel } from "@/pages/console/classLabel";
import {
  buildEnrollmentGrid,
  downloadEnrollmentXlsx,
  enrollmentFileName,
} from "@/pages/console/enrollment/exportGrid";
import type { ClassRow } from "@/pages/console/enrollment/format";

const row = (over: Partial<ClassRow> = {}): ClassRow => ({
  classId: "c1",
  grade: "고1",
  groupName: "A레벨",
  className: "1",
  homeroomName: "김담임 선생님",
  total: 30,
  pendingCount: 3,
  capacity: 32,
  joined: 28,
  services: {
    diagnosis: 28,
    goal: 15,
    growth: 0,
    performance: 0,
    selfeval: 0,
    inquiry: 3,
  },
  goalRateAvg: 57,
  ...over,
});

describe("buildEnrollmentGrid", () => {
  it("제목, 조회 조건, 서비스별 이용, 반별 표, 합계 행 순으로 집계값을 담는다", () => {
    const grid = buildEnrollmentGrid({
      rows: [
        row(),
        row({
          classId: "c2",
          className: "2",
          total: 10,
          pendingCount: 0,
          capacity: null,
          joined: 5,
          homeroomName: null,
          goalRateAvg: null,
          services: {
            diagnosis: 5,
            goal: 0,
            growth: 0,
            performance: 0,
            selfeval: 0,
            inquiry: 0,
          },
        }),
      ],
      filter: { grade: "학년: 1학년", class: "반: 전체" },
      asOf: "2026-11-05",
      scopeLabel: "1학년",
      gradeLabel: (g) => gradeLabel(g, false),
    });

    expect(grid[0]).toEqual(["이용현황"]);
    expect(grid[1]).toEqual(["조회 조건", "학년: 1학년", "반: 전체"]);
    expect(grid[2]).toEqual(["집계 기준", "1학년, 2026.11.05 기준"]);
    const header = grid.findIndex((r) => r[0] === "담임 선생님");
    expect(grid[header]).toEqual([
      "담임 선생님",
      "학년",
      "반",
      "총원",
      "정원",
      "미가입",
      "이용 학생",
      "학습진단",
      "목표관리",
      "성장설계",
      "수행평가",
      "자기평가",
      "심화탐구",
      "목표 실행률 평균",
    ]);
    expect(grid[header + 1]).toEqual([
      "김담임 선생님",
      "1학년-A레벨",
      "1반",
      30,
      32,
      3,
      28,
      "28명 (93%)",
      "15명 (50%)",
      "0명 (0%)",
      "0명 (0%)",
      "0명 (0%)",
      "3명 (10%)",
      "57%",
    ]);
    expect(grid[header + 2]).toEqual([
      "담임 선생님 없음",
      "1학년-A레벨",
      "2반",
      10,
      "",
      0,
      5,
      "5명 (50%)",
      "0명 (0%)",
      "0명 (0%)",
      "0명 (0%)",
      "0명 (0%)",
      "0명 (0%)",
      "",
    ]);
    expect(grid[header + 3]).toEqual([
      "합계",
      "",
      "",
      40,
      32,
      3,
      33,
      "33명 (83%)",
      "15명 (38%)",
      "0명 (0%)",
      "0명 (0%)",
      "0명 (0%)",
      "3명 (8%)",
      "",
    ]);
  });

  it("수식으로 읽힐 담임 선생님 이름 앞에 작은따옴표를 붙인다", () => {
    const grid = buildEnrollmentGrid({
      rows: [row({ homeroomName: '=HYPERLINK("x")' })],
      filter: { grade: "", class: "" },
      asOf: "2026-11-05",
      scopeLabel: "전체",
      gradeLabel: (g) => gradeLabel(g, false),
    });

    const header = grid.findIndex((r) => r[0] === "담임 선생님");
    expect(grid[header + 1]?.[0]).toBe('\'=HYPERLINK("x")');
  });

  it("학원은 학년 칸에 고1 같은 원래 값을, 다학년은 다학년을 적는다", () => {
    const grid = buildEnrollmentGrid({
      rows: [row(), row({ classId: "c2", grade: null, groupName: null })],
      filter: { grade: "", class: "" },
      asOf: "2026-11-05",
      scopeLabel: "전체",
      gradeLabel: (g) => gradeLabel(g, true),
    });

    const header = grid.findIndex((r) => r[0] === "담임 선생님");
    expect(grid[header + 1]?.[1]).toBe("고1-A레벨");
    expect(grid[header + 2]?.[1]).toBe("다학년");
  });
});

describe("enrollmentFileName", () => {
  it.each([["위닝에듀"], ["스쿨멘토"]])(
    "사이트 이름(%s)_이용현황_날짜 에 확장자를 붙인다",
    (brandName) => {
      siteState.brandName = brandName;

      expect(enrollmentFileName("2026-11-05")).toBe(
        `${brandName}_이용현황_20261105.xlsx`,
      );
    },
  );
});

describe("buildEnrollmentGrid 미가입(QA 52)", () => {
  it("반별 미가입과 합계 행이 화면과 같은 값이다", () => {
    const grid = buildEnrollmentGrid({
      rows: [
        row({ total: 8, capacity: 12, pendingCount: 0 }),
        row({ classId: "c2", total: 30, capacity: 32, pendingCount: 3 }),
      ],
      filter: { grade: "", class: "" },
      asOf: "2026-11-05",
      scopeLabel: "",
      gradeLabel: (g) => gradeLabel(g, false),
    });

    const header = grid.findIndex((r) => r[0] === "담임 선생님");
    expect(grid[header + 1]?.[5]).toBe(4);
    expect(grid[header + 2]?.[5]).toBe(3);
    expect(grid[header + 3]?.[5]).toBe(7);
  });
});

describe("downloadEnrollmentXlsx", () => {
  it("시트를 압축해서 담고 같은 행이 다시 읽힌다", async () => {
    const create = vi.fn((_blob: Blob) => "blob:enrollment");
    URL.createObjectURL = create as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const rows = Array.from({ length: 200 }, () => ["같은 값", 1]);

    await downloadEnrollmentXlsx(rows, "2026-11-05");

    const bytes = await blobBytes(create.mock.calls[0]?.[0] as Blob);
    expect(zipEntryMethod(bytes, "xl/worksheets/sheet1.xml")).toBe(8);
    const read = XLSX.read(bytes, { type: "array" });
    expect(
      XLSX.utils.sheet_to_json(read.Sheets.이용현황 as XLSX.WorkSheet, {
        header: 1,
      }),
    ).toEqual(rows);
    click.mockRestore();
  });
});
