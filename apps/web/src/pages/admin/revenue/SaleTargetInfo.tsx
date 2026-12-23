// 처리 대상 정보(REV-05#3.1). 매출조정과 매출취소 칸이 함께 쓴다.

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { formatMoney } from "@/pages/admin/revenue/format";

interface SaleTargetInfoProps {
  orderId: string;
  approveNo: string | null;
  studentName: string | null;
  program: string;
  paidAt: string | null;
  amount: number;
}

export default function SaleTargetInfo({
  orderId,
  approveNo,
  studentName,
  program,
  paidAt,
  amount,
}: SaleTargetInfoProps) {
  const rows = [
    ["주문번호", orderId],
    ["승인번호", approveNo ?? "-"],
    ["수강자명", studentName ?? "-"],
    ["프로그램", program],
    ["결제일시", paidAt ? formatDateTimeDotted(paidAt) : "-"],
    ["실납부금액", formatMoney(amount)],
  ];
  return (
    <dl className="mb-4 grid gap-3 rounded-md bg-muted px-4 py-3 text-sm sm:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
