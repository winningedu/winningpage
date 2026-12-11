import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError } from "@/lib/http/client";
import { settlementMonthlyQuery } from "@/pages/admin/settlement/api";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { toastSuccess, toastWarning } from "@/pages/admin/shared/adminToast";
import { downloadCsv, formatValue } from "@/pages/admin/shared/csvExport";
import { useSensitiveActionGate } from "@/pages/admin/shared/SensitiveActionGate";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

// ---------------------------------------------------------------------------
// 월별 정산(REV-07). 그 달에 속한 일일 정산 값의 합을 최근 달부터 보인다.
// 엑셀 다운로드 말고는 검색, 필터, 편집이 없다(REV-07#3). 비고(REV-07#2)는 서버가 단 마감 상태를 그대로 보인다.
// ---------------------------------------------------------------------------

const AMOUNT_KEYS = [
  "sale_amount",
  "discount_amount",
  "paid_amount",
  "refund_amount",
  "net_amount",
] as const;

// REV-07#1 의 칸 순서. 내려받기도 같은 칸이다.
const CSV_COLUMNS = [
  { key: "no", label: "번호" },
  { key: "settlement_month", label: "정산월" },
  { key: "sale_amount", label: "판매금액", type: "money" },
  { key: "discount_amount", label: "감면액", type: "money" },
  { key: "paid_amount", label: "실납부금액", type: "money" },
  { key: "refund_amount", label: "환불금액", type: "money" },
  { key: "net_amount", label: "순매출액", type: "money" },
  { key: "note", label: "비고" },
];

export default function MonthlySettlementAdmin() {
  const query = useQuery(settlementMonthlyQuery);
  const months = query.data ?? [];
  const error = query.error
    ? query.error instanceof ApiError
      ? query.error.detail
      : "월별 정산을 불러오지 못했어요."
    : "";
  const { requestAccess, gate } = useSensitiveActionGate();

  // REV-01#18 순서: 내보낼 줄 확인, 사유와 비밀번호(게이트), 접근 기록, 내려받기.
  function requestExport() {
    if (months.length === 0) {
      toastWarning("내보낼 표 데이터가 없습니다.");
      return;
    }
    requestAccess({
      action: "download",
      resourceKey: "monthlySettlement",
      title: "월별 정산 다운로드",
      description: `월별 정산 ${months.length.toLocaleString()}건이 CSV 파일로 저장됩니다.`,
      rowCount: months.length,
      onGranted: () => {
        downloadCsv(
          "월별정산.csv",
          months.map((row, index) => ({ ...row, no: index + 1 })),
          CSV_COLUMNS,
        );
        toastSuccess(
          "CSV 파일이 다운로드되었습니다. (Excel에서 바로 열 수 있습니다)",
        );
      },
    });
  }

  return (
    <div>
      {gate}
      <div className="mb-6 flex items-center justify-between gap-2 bg-white px-6 py-5 shadow-sm">
        <h1 className="text-xl font-semibold">월별 정산</h1>
        <Button type="button" size="lg" onClick={requestExport}>
          <Download size={14} aria-hidden="true" />
          엑셀 다운로드
        </Button>
      </div>

      {error && (
        <div role="alert" className="mb-4 text-sm font-medium text-red-600">
          {error}
        </div>
      )}

      {query.isPending ? (
        <AdminTableSkeleton
          columns={CSV_COLUMNS.length}
          label="월별 정산을 불러오는 중입니다."
        />
      ) : (
        !error && (
          <div className="bg-white p-6 shadow-sm">
            <AdminTableFrame label="월별 정산" className="min-w-[50rem]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {CSV_COLUMNS.map((column) => (
                    <TableHead
                      key={column.key}
                      scope="col"
                      className="px-3 py-3 text-left font-semibold whitespace-normal"
                    >
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {months.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={CSV_COLUMNS.length}
                      className="py-12 text-center text-muted-foreground"
                    >
                      등록된 데이터가 없습니다.
                    </TableCell>
                  </TableRow>
                ) : (
                  months.map((row, index) => (
                    <TableRow key={row.settlement_month}>
                      <TableCell className="px-3 py-3">{index + 1}</TableCell>
                      <TableCell className="px-3 py-3">
                        {row.settlement_month}
                      </TableCell>
                      {AMOUNT_KEYS.map((key) => (
                        <TableCell key={key} className="px-3 py-3">
                          {formatValue(row[key], "money")}
                        </TableCell>
                      ))}
                      <TableCell className="px-3 py-3">{row.note}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </AdminTableFrame>
          </div>
        )
      )}
    </div>
  );
}
