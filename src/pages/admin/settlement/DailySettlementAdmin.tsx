import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import type {
  SettlementDailyQuery,
  SettlementDay,
} from "#shared/revenue/settlement.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError } from "@/lib/http/client";
import { cn } from "@/lib/utils";
import {
  closeSettlement,
  settlementDailyQuery,
  settlementKeys,
} from "@/pages/admin/settlement/api";
import { SettlementTotalRow } from "@/pages/admin/settlement/SettlementTotalRow";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import {
  toastError,
  toastSuccess,
  toastWarning,
} from "@/pages/admin/shared/adminToast";
import { downloadCsv } from "@/pages/admin/shared/csvExport";
import { formatAmount } from "@/pages/admin/shared/formatAmount";
import { ActionButton, Field } from "@/pages/admin/shared/formFields";
import { useSensitiveActionGate } from "@/pages/admin/shared/SensitiveActionGate";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import { TotalCount } from "@/pages/admin/shared/TotalCount";

// ---------------------------------------------------------------------------
// 일일 정산(REV-06). 날짜마다 매출과 환불 합계를 보이고, 지난 미마감 날을 마감한다.
// 날짜는 서버가 플랫폼 시간대(app_settings.settlement_time_zone)로 자른 달력 날짜라 그대로 보인다.
// ---------------------------------------------------------------------------

// REV-06#2 의 칸 순서. 관리 칸은 줄 버튼이다.
const COLUMNS = [
  "번호",
  "정산일",
  "판매금액",
  "감면액",
  "실납부금액",
  "환불금액",
  "순매출액",
  "상태",
  "관리",
] as const;

const AMOUNT_KEYS = [
  "sale_amount",
  "discount_amount",
  "paid_amount",
  "refund_amount",
  "net_amount",
] as const;

// 내려받기 칸(REV-06#5, REV-01#18). 관리 칸은 뺀다.
const CSV_COLUMNS = [
  { key: "no", label: "번호" },
  { key: "settlement_date", label: "정산일" },
  { key: "sale_amount", label: "판매금액", type: "money" },
  { key: "discount_amount", label: "감면액", type: "money" },
  { key: "paid_amount", label: "실납부금액", type: "money" },
  { key: "refund_amount", label: "환불금액", type: "money" },
  { key: "net_amount", label: "순매출액", type: "money" },
  { key: "status_label", label: "상태" },
];

const STATUS_LABEL: Record<SettlementDay["status"], string> = {
  closed: "마감완료",
  open: "미마감",
};

// 상태 색(P6): 마감완료는 success 배경, 미마감은 warning 배경. 글자가 있어 색만으로 뜻을 전하지 않는다.
const STATUS_BADGE_CLASS: Record<SettlementDay["status"], string> = {
  closed: "bg-surface-success text-foreground",
  open: "bg-surface-warning text-foreground",
};

// 금액 머리글은 CSV_COLUMNS 의 money 칸 이름으로 정한다.
const MONEY_LABELS = new Set<string>(
  CSV_COLUMNS.filter((column) => column.type === "money").map(
    (column) => column.label,
  ),
);

export default function DailySettlementAdmin() {
  const canEdit = useCanEditSection();
  // 조회 기간(시작일, 종료일)과 상태 필터(REV-06#3). 빈 값은 조건에서 뺀다.
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const filters: SettlementDailyQuery = {
    ...(from && { from }),
    ...(to && { to }),
    ...((status === "closed" || status === "open") && { status }),
  };
  const query = useQuery(settlementDailyQuery(filters));
  const days = query.data ?? [];
  const error = query.error
    ? query.error instanceof ApiError
      ? query.error.detail
      : "일일 정산을 불러오지 못했어요."
    : "";
  const queryClient = useQueryClient();
  // 마감 뒤에는 목록과 메뉴 배지, 대시보드 "일일정산 미마감 건"을 같이 다시 읽는다(모두 settlementKeys.all 아래다).
  const close = useMutation({
    mutationFn: closeSettlement,
    onSuccess: (row) => {
      toastSuccess(`${row.settlement_date} 정산이 마감 처리되었습니다.`);
    },
    onError: (failure) => {
      toastError(
        failure instanceof ApiError
          ? failure.detail
          : "일일 정산을 마감하지 못했어요.",
      );
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: settlementKeys.all }),
  });

  const { requestAccess, gate } = useSensitiveActionGate();

  // REV-01#18 순서: 내보낼 줄 확인, 사유와 비밀번호(게이트), 접근 기록, 내려받기.
  function requestExport() {
    if (days.length === 0) {
      toastWarning("내보낼 표 데이터가 없습니다.");
      return;
    }
    requestAccess({
      action: "download",
      resourceKey: "dailySettlement",
      title: "일일 정산 다운로드",
      description: `일일 정산 ${days.length.toLocaleString()}건이 CSV 파일로 저장됩니다.`,
      rowCount: days.length,
      onGranted: () => {
        downloadCsv(
          "일일정산.csv",
          days.map((row, index) => ({
            ...row,
            no: index + 1,
            status_label: STATUS_LABEL[row.status],
          })),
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
      <AdminPageHeader
        title="일일 정산"
        description="일자별 매출과 환불을 자동 집계합니다. 지난 날의 거래가 확정되면 마감 처리하세요."
      />
      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            <ActionButton
              variant="light"
              onClick={() => {
                setFrom("");
                setTo("");
                setStatus("");
              }}
            >
              초기화
            </ActionButton>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={requestExport}
            >
              <Download size={14} aria-hidden="true" />
              엑셀 다운로드
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-[10rem]">
              <Field label="시작일">
                <Input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  className="h-9 font-medium"
                />
              </Field>
            </div>
            <div className="w-full sm:w-[10rem]">
              <Field label="종료일">
                <Input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  className="h-9 font-medium"
                />
              </Field>
            </div>
            <div className="w-full sm:w-[10rem]">
              <Field label="상태">
                <NativeSelect
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className="w-full [&>select]:h-9 [&>select]:font-medium"
                >
                  <NativeSelectOption value="">전체 상태</NativeSelectOption>
                  <NativeSelectOption value="closed">
                    마감완료
                  </NativeSelectOption>
                  <NativeSelectOption value="open">미마감</NativeSelectOption>
                </NativeSelect>
              </Field>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-4 text-sm font-medium text-destructive">
          {error}
        </div>
      )}

      {query.isPending ? (
        <AdminTableSkeleton
          columns={COLUMNS.length}
          label="일일 정산을 불러오는 중입니다."
        />
      ) : (
        !error && (
          <div className="bg-white p-6 shadow-sm">
            <TotalCount count={days.length} />
            <AdminTableFrame label="일일 정산" className="min-w-[55rem]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {COLUMNS.map((name) => (
                    <TableHead
                      key={name}
                      scope="col"
                      className={cn(
                        "px-3 py-3 text-left font-semibold whitespace-normal",
                        MONEY_LABELS.has(name) && "text-right tabular-nums",
                        name === "관리" && "sticky right-0 border-l bg-white",
                      )}
                    >
                      {MONEY_LABELS.has(name) ? `${name}(원)` : name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {days.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={COLUMNS.length}
                      className="py-12 text-center text-muted-foreground"
                    >
                      등록된 데이터가 없습니다.
                    </TableCell>
                  </TableRow>
                ) : (
                  days.map((row, index) => (
                    <TableRow key={row.settlement_date}>
                      <TableCell className="px-3 py-3">{index + 1}</TableCell>
                      <TableCell className="px-3 py-3">
                        {row.settlement_date}
                      </TableCell>
                      {AMOUNT_KEYS.map((key) => (
                        <TableCell
                          key={key}
                          className={cn(
                            "px-3 py-3 text-right tabular-nums",
                            key === "net_amount" &&
                              row.net_amount < 0 &&
                              "text-destructive",
                          )}
                        >
                          {formatAmount(row[key])}
                        </TableCell>
                      ))}
                      <TableCell className="px-3 py-3">
                        <Badge
                          variant="outline"
                          className={STATUS_BADGE_CLASS[row.status]}
                        >
                          {STATUS_LABEL[row.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="sticky right-0 border-l bg-white px-3 py-3">
                        {canEdit && row.closable && (
                          <ActionButton
                            variant="light"
                            disabled={close.isPending}
                            onClick={() => close.mutate(row.settlement_date)}
                          >
                            마감 처리
                          </ActionButton>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
              <SettlementTotalRow rows={days} leadingColumns={2}>
                <TableCell />
                <TableCell className="sticky right-0 border-l bg-muted" />
              </SettlementTotalRow>
            </AdminTableFrame>
          </div>
        )
      )}
    </div>
  );
}
