// 일괄 업로드용 xlsx 내보내기가 함께 쓰는 셀 처리.

import type * as XLSX from "xlsx";

/** 엑셀 셀 하나에 넣을 수 있는 최대 글자 수. */
export const MAX_XLSX_CELL_LENGTH = 32767;

export const TRUNCATION_MARKER =
  "\u2026[셀 한도 초과로 잘림 \u2014 이 셀을 그대로 업로드하면 데이터가 손상됩니다]";

/** 한도를 넘는 문자열은 표시를 붙여 자르고 truncatedCells 에 위치와 원래 길이를 남긴다. */
export function truncateIfNeeded<Location extends object>(
  value: string | number | boolean,
  location: Location,
  truncatedCells: (Location & { originalLength: number })[],
): string | number | boolean {
  if (typeof value !== "string" || value.length <= MAX_XLSX_CELL_LENGTH)
    return value;
  const keep = MAX_XLSX_CELL_LENGTH - TRUNCATION_MARKER.length;
  truncatedCells.push({ ...location, originalLength: value.length });
  return value.slice(0, keep) + TRUNCATION_MARKER;
}

/**
 * 문자열 셀을 문자열 타입으로 고정해 '=' 등으로 시작하는 값이 수식이 되지 않게 한다.
 * 값 앞에 작은따옴표를 붙이지 않는다. 내려받은 파일을 다시 올릴 때 값이 바뀌기 때문이다.
 * xlsx 는 셀마다 타입을 저장하므로 타입만 고정하면 된다.
 */
export function forceStringCellTypes(
  worksheet: XLSX.WorkSheet,
): XLSX.WorkSheet {
  for (const address of Object.keys(worksheet)) {
    if (address.startsWith("!")) continue;
    const cell = worksheet[address];
    if (cell && typeof cell.v === "string") {
      cell.t = "s";
      delete cell.f;
    }
  }
  return worksheet;
}
