// 매출 상세 CSV 줄(REV-01#18). 상태 칸은 화면과 같은 상태 말이다.

import { approvalLabel, paymentMethodLabel } from "./paymentDisplay";
import { revenueStatusWord } from "./revenueStatus";

type ExportInput = Parameters<typeof revenueStatusWord>[0] &
  Parameters<typeof paymentMethodLabel>[0];

export function revenueExportRow<T extends ExportInput>(row: T) {
  return {
    ...row,
    payment_method_label: paymentMethodLabel(row),
    approval_label: approvalLabel(row),
    status_label: revenueStatusWord(row).label,
  };
}
