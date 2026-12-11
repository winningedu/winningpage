// 엑셀 내려받기. 화면에 보이는 행을 고른 칸만, 표 순서대로 만든다.

import * as XLSX from "xlsx";
import { formatDate } from "#core/time/format.js";
import type { AdminProduct } from "@/pages/admin/products/api";
import {
  discountRate,
  registeredDateText,
  statusText,
} from "@/pages/admin/products/display";
import { triggerXlsxDownload } from "@/pages/admin/shared/xlsxDownload";

type ExportCell = string | number | null;

interface ExportColumn {
  key: string;
  label: string;
  cell: (product: AdminProduct, tz?: string) => ExportCell;
}

// 수식으로 읽힐 수 있는 첫 글자(CSV/엑셀 수식 주입). 전각 기호까지 막는다.
const FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/;

/** 글자 칸이 수식으로 읽히지 않게 앞에 작은따옴표를 붙인다. */
export function guardCell(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

// 표(ProductList)의 칸 순서. 관리하기 칸은 내려받지 않는다. 금액과 할인율은 숫자로, 할인이 없으면 빈 칸이다.
export const EXPORT_COLUMNS: readonly ExportColumn[] = [
  {
    key: "recommended",
    label: "추천배지",
    cell: (p) => guardCell(p.is_recommended ? "ON" : "OFF"),
  },
  {
    key: "category",
    label: "카테고리",
    cell: (p) => guardCell(p.service_name),
  },
  { key: "name", label: "상품명", cell: (p) => guardCell(p.name) },
  { key: "listPrice", label: "정상가", cell: (p) => p.list_price },
  {
    key: "discount",
    label: "할인율",
    cell: (p) => discountRate(p.list_price, p.price),
  },
  {
    key: "price",
    label: "판매가",
    cell: (p) =>
      discountRate(p.list_price, p.price) === null ? null : p.price,
  },
  {
    key: "status",
    label: "상태",
    cell: (p) => guardCell(statusText(p.is_active, p.is_orderable)),
  },
  {
    key: "createdAt",
    label: "등록일자",
    cell: (p, tz) => guardCell(registeredDateText(p.created_at, tz)),
  },
];

/** 머리글 한 줄과 상품마다 한 줄. tz 는 테스트용이고 생략하면 브라우저 시간대다. */
export function buildExportRows(
  products: readonly AdminProduct[],
  columnKeys: readonly string[],
  tz?: string,
): ExportCell[][] {
  const chosen = EXPORT_COLUMNS.filter((column) =>
    columnKeys.includes(column.key),
  );
  return [
    chosen.map((column) => column.label),
    ...products.map((product) =>
      chosen.map((column) => column.cell(product, tz)),
    ),
  ];
}

export function exportFileName(now: Date, tz?: string): string {
  return `상품목록_${formatDate(now, tz).replaceAll("-", "")}.xlsx`;
}

export function downloadProductsXlsx(rows: ExportCell[][]): void {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet(rows),
    "상품목록",
  );
  triggerXlsxDownload(workbook, exportFileName(new Date()));
}
