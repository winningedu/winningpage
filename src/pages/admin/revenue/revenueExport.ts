// 매출 상세 CSV 줄(REV-01#18). 상태 칸은 화면과 같은 상태 말이다.

import type { RevenueRow } from "@/pages/admin/revenue/api";
import {
  approvalLabel,
  paymentMethodLabel,
} from "@/pages/admin/revenue/paymentDisplay";

type ExportInput = Pick<RevenueRow, "status_word" | "payer_phone_masked"> &
  Parameters<typeof paymentMethodLabel>[0];

export function revenueExportRow<T extends ExportInput>(row: T) {
  return {
    ...row,
    payment_method_label: paymentMethodLabel(row),
    approval_label: approvalLabel(row),
    status_label: row.status_word ?? "",
    payer_phone_masked: row.payer_phone_masked ?? "-",
  };
}
