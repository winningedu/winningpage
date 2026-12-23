// 조정 등록 명단(REV-05#7)과 매출 취소 명단(REV-05#8).

import { useQuery } from "@tanstack/react-query";
import { formatDate } from "@winning/core/time/format.js";
import { type ReactNode, useId } from "react";
import { Badge } from "@/components/ui/badge";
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
  saleAdjustmentsQuery,
  saleCancellationsQuery,
} from "@/pages/admin/revenue/salesAdjustApi";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { formatAmount } from "@/pages/admin/shared/formatAmount";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import { TotalCount } from "@/pages/admin/shared/TotalCount";

interface SaleListProps {
  title: string;
  columns: string[];
  rows: ReactNode[][] | undefined;
  moneyColumns: string[];
  error: Error | null;
  fallbackError: string;
}

const ADJUSTMENT_COLUMNS = [
  "번호",
  "조정일",
  "주문번호",
  "수강자명",
  "조정유형",
  "조정 전",
  "조정 후",
  "차액",
  "세부 내용",
  "처리자",
  "상태",
];

const ADJUSTMENT_MONEY_COLUMNS = ["조정 전", "조정 후", "차액"];

const CANCELLATION_COLUMNS = [
  "번호",
  "취소일",
  "주문번호",
  "승인번호",
  "수강자명",
  "유형",
  "취소금액",
  "세부 내용",
  "처리자",
  "상태",
];

const CANCELLATION_MONEY_COLUMNS = ["취소금액"];

export function SaleCancellationList() {
  const query = useQuery(saleCancellationsQuery);
  return (
    <SaleList
      title="매출 취소 명단"
      columns={CANCELLATION_COLUMNS}
      moneyColumns={CANCELLATION_MONEY_COLUMNS}
      error={query.error}
      fallbackError="매출 취소 명단을 불러오지 못했어요."
      rows={query.data?.map((item, index) => [
        index + 1,
        formatDate(item.created_at),
        item.order_id,
        item.approve_no ?? "-",
        item.student_name ?? "-",
        item.cancel_type,
        formatAmount(item.amount),
        item.detail,
        item.processor_name,
        <Badge key="status" variant="destructive">
          취소완료
        </Badge>,
      ])}
    />
  );
}

export function SaleAdjustmentList() {
  const query = useQuery(saleAdjustmentsQuery);
  return (
    <SaleList
      title="조정 등록 명단"
      columns={ADJUSTMENT_COLUMNS}
      moneyColumns={ADJUSTMENT_MONEY_COLUMNS}
      error={query.error}
      fallbackError="매출 조정 명단을 불러오지 못했어요."
      rows={query.data?.map((item, index) => [
        index + 1,
        formatDate(item.created_at),
        item.order_id,
        item.student_name ?? "-",
        item.adjust_type,
        formatAmount(item.before_paid),
        formatAmount(item.after_paid),
        <Difference key="diff" amount={item.after_paid - item.before_paid} />,
        item.detail,
        item.processor_name,
        <Badge key="status" className="bg-surface-success text-foreground">
          반영완료
        </Badge>,
      ])}
    />
  );
}

// 차액은 늘면 초록, 줄면 빨강이다(REV-05#7.2).
function Difference({ amount }: { amount: number }) {
  return (
    <span
      className={cn(
        amount > 0 && "text-green-600",
        amount < 0 && "text-destructive",
      )}
    >
      {amount > 0 && "+"}
      {formatAmount(amount)}
    </span>
  );
}

function SaleList({
  title,
  columns,
  rows,
  moneyColumns,
  error,
  fallbackError,
}: SaleListProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="mb-6 bg-white p-6 shadow-sm"
    >
      <h2 id={headingId} className="mb-3 text-base font-semibold">
        {title}
      </h2>
      {error ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error instanceof ApiError ? error.detail : fallbackError}
        </p>
      ) : !rows ? (
        <AdminTableSkeleton
          columns={columns.length}
          label={`${title}을 불러오는 중입니다.`}
        />
      ) : (
        <>
          <TotalCount count={rows.length} />
          <AdminTableFrame label={title} className="min-w-[70rem]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((name) => (
                  <TableHead
                    key={name}
                    scope="col"
                    className={cn(
                      "px-3 py-3 font-semibold",
                      moneyColumns.includes(name) && "text-right tabular-nums",
                    )}
                  >
                    {moneyColumns.includes(name) ? `${name}(원)` : name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="py-12 text-center text-muted-foreground"
                  >
                    등록된 데이터가 없습니다.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row, index) => (
                  // 번호 칸이 곧 줄의 순서라 순서를 key 로 쓴다.
                  // biome-ignore lint/suspicious/noArrayIndexKey: 읽기 전용 표라 줄이 따로 상태를 갖지 않는다.
                  <TableRow key={index}>
                    {row.map((cell, column) => (
                      <TableCell
                        key={columns[column]}
                        className={cn(
                          "px-3 py-3",
                          moneyColumns.includes(columns[column] ?? "") &&
                            "text-right tabular-nums",
                        )}
                      >
                        {cell}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              )}
            </TableBody>
          </AdminTableFrame>
        </>
      )}
    </section>
  );
}
