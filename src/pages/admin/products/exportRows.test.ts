// 엑셀 내려받기 순수 함수. 수식 주입 방지와 행 만들기, 파일 이름을 확인한다.

import { describe, expect, test } from "vitest";
import type { AdminProduct } from "@/pages/admin/products/api";
import {
  buildExportRows,
  EXPORT_COLUMNS,
  exportFileName,
  guardCell,
} from "@/pages/admin/products/exportRows";

const product = (over: Partial<AdminProduct> = {}): AdminProduct => ({
  id: "p1",
  service_key: "growth",
  service_name: "성장설계",
  name: "성장설계 1개월",
  list_price: 75000,
  price: 67500,
  is_recommended: true,
  is_active: true,
  is_orderable: true,
  created_at: "2026-09-14T12:00:00Z",
  badge: null,
  display_starts_on: null,
  display_ends_on: null,
  duration_months: 1,
  session_quota: null,
  validity_days: null,
  base_monthly_price: null,
  program_key: "target",
  tenant_id: null,
  is_bundle: false,
  components: [],
  ...over,
});

describe("guardCell", () => {
  test.each([
    "=SUM(A1)",
    "+1",
    "-1",
    "@cmd",
    "\tx",
    "\rx",
    "\nx",
    "＝1",
    "＋1",
    "－1",
    "＠x",
  ])("%j 로 시작하는 글자는 작은따옴표를 앞에 붙인다", (text) => {
    expect(guardCell(text)).toBe(`'${text}`);
  });

  test("그 밖의 글자는 그대로 둔다", () => {
    expect(guardCell("성장설계 =1")).toBe("성장설계 =1");
    expect(guardCell("")).toBe("");
  });
});

describe("buildExportRows", () => {
  const all = EXPORT_COLUMNS.map((column) => column.key);

  test("내려받을 칸은 표 순서의 8칸이고 관리하기는 없다", () => {
    expect(EXPORT_COLUMNS.map((column) => column.label)).toEqual([
      "추천배지",
      "카테고리",
      "상품명",
      "정상가",
      "할인율",
      "판매가",
      "상태",
      "등록일자",
    ]);
  });

  test("첫 행은 머리글이고 금액과 할인율은 숫자다", () => {
    expect(buildExportRows([product()], all, "UTC")).toEqual([
      [
        "추천배지",
        "카테고리",
        "상품명",
        "정상가",
        "할인율",
        "판매가",
        "상태",
        "등록일자",
      ],
      [
        "ON",
        "성장설계",
        "성장설계 1개월",
        75000,
        10,
        67500,
        "판매 중",
        "2026. 09. 14",
      ],
    ]);
  });

  test("할인이 없으면 할인율과 판매가 칸은 비운다", () => {
    const rows = buildExportRows(
      [product({ list_price: 5000, price: 5000, is_recommended: false })],
      ["recommended", "listPrice", "discount", "price"],
      "UTC",
    );
    expect(rows[1]).toEqual(["OFF", 5000, null, null]);
  });

  test("고른 칸만 표 순서대로 낸다", () => {
    const rows = buildExportRows(
      [product({ is_active: false })],
      ["status", "name"],
      "UTC",
    );
    expect(rows).toEqual([
      ["상품명", "상태"],
      ["성장설계 1개월", "숨김"],
    ]);
  });

  test("글자 칸은 수식 주입 방지를 거친다", () => {
    const rows = buildExportRows(
      [product({ name: "=HYPERLINK(1)", service_name: "@x" })],
      ["category", "name"],
      "UTC",
    );
    expect(rows[1]).toEqual(["'@x", "'=HYPERLINK(1)"]);
  });
});

describe("exportFileName", () => {
  test("상품목록_YYYYMMDD.xlsx 이고 날짜는 지정한 시간대 기준이다", () => {
    const now = new Date("2026-12-04T16:00:00Z");
    expect(exportFileName(now, "UTC")).toBe("상품목록_20261204.xlsx");
    expect(exportFileName(now, "Asia/Seoul")).toBe("상품목록_20261205.xlsx");
  });
});
