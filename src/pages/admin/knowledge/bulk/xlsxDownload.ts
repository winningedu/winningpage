// 엑셀 내려받기. 통합 문서를 파일로 만들어 브라우저 다운로드를 띄운다. 파일명은 제목_연월일.xlsx 다.

import type * as XLSX from "xlsx";
import { pad2, triggerXlsxDownload } from "@/lib/xlsx/download";

export function downloadXlsx(
  workbook: XLSX.WorkBook,
  title: string,
  today: Date,
) {
  triggerXlsxDownload(
    workbook,
    `${title}_${today.getFullYear()}${pad2(today.getMonth() + 1)}${pad2(today.getDate())}.xlsx`,
  );
}
