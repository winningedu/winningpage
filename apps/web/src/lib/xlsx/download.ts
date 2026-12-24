import * as XLSX from "xlsx";

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

// XLSX.writeFile 대신 XLSX.write(버퍼만 생성)와 수동 다운로드를 쓴다. writeFile 의 Node ESM/CJS 환경 감지가
// 불안정한 문제를 겪은 적이 있어 프로덕션 경로도 같은 방식으로 통일한다.
export function triggerXlsxDownload(
  workbook: XLSX.WorkBook,
  fileName: string,
): void {
  const wbout = XLSX.write(workbook, {
    bookType: "xlsx",
    type: "array",
    compression: true,
  });
  const blob = new Blob([wbout], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
