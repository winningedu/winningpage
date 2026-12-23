import type { SettlementDay } from "@winning/shared/revenue/settlement.js";
import type { ReactNode } from "react";
import { TableCell, TableFooter, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatAmount } from "@/pages/admin/shared/formatAmount";

type Amounts = Pick<SettlementDay, (typeof AMOUNT_KEYS)[number]>;

interface SettlementTotalRowProps {
  /** 화면에 걸러진 줄. 비어 있으면 합계 행을 그리지 않는다. */
  rows: Amounts[];
  /** 금액 칸 앞의 칸 수(번호, 날짜). "합계" 한 칸으로 합친다. */
  leadingColumns: number;
  /** 금액 칸 뒤의 빈 칸들(상태, 관리, 비고). */
  children: ReactNode;
}

export const AMOUNT_KEYS = [
  "sale_amount",
  "discount_amount",
  "paid_amount",
  "refund_amount",
  "net_amount",
] as const;

// 일일 정산과 월별 정산의 합계 행.
export function SettlementTotalRow({
  rows,
  leadingColumns,
  children,
}: SettlementTotalRowProps) {
  if (rows.length === 0) return null;
  return (
    <TableFooter>
      <TableRow>
        <TableCell colSpan={leadingColumns} className="px-3 py-3">
          합계
        </TableCell>
        {AMOUNT_KEYS.map((key) => {
          const total = rows.reduce((sum, row) => sum + row[key], 0);
          return (
            <TableCell
              key={key}
              className={cn(
                "px-3 py-3 text-right tabular-nums",
                key === "net_amount" && total < 0 && "text-destructive",
              )}
            >
              {formatAmount(total)}
            </TableCell>
          );
        })}
        {children}
      </TableRow>
    </TableFooter>
  );
}
