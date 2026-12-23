// 환불 처리 대장 상세(REV-04#6). 대장 줄의 값을 그대로 보이고, 결제사 거래번호, 송금 증빙, 처리 메모는 있을 때만 보인다.

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { lateCompensationSentSchema } from "@winning/shared/refund/contract.js";
import { DialogContentBox } from "@/components/DialogContentBox";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatWon,
  LEDGER_STATUS_OPTIONS,
} from "@/pages/admin/revenue/refundStatus";

interface LedgerDetailDialogProps {
  row: Record<string, unknown>;
  onClose: () => void;
}

const text = (value: unknown) =>
  value === null || value === undefined ? "" : String(value);
const money = (value: unknown) =>
  typeof value === "number" ? formatWon(value) : "";

export default function LedgerDetailDialog({
  row,
  onClose,
}: LedgerDetailDialogProps) {
  const rows: [string, string][] = [
    [
      "처리일",
      typeof row.processed_at === "string"
        ? formatDateTimeDotted(row.processed_at)
        : "",
    ],
    ...(row.source === "manual" && row.request_date
      ? [["요청일", text(row.request_date)] as [string, string]]
      : []),
    ["수강자명", text(row.student_name)],
    ["프로그램", text(row.program_name)],
    ["소속코드", text(row.tenant_name)],
    ["납부금액", money(row.paid_amount)],
    ["환불금액", money(row.refund_amount)],
    ["환불방법", text(row.refund_method)],
    ["처리자", text(row.processed_by_name)],
    ["사유", text(row.reason_label)],
    [
      "상태",
      LEDGER_STATUS_OPTIONS.find((option) => option.value === row.status)
        ?.label ?? text(row.status),
    ],
  ];
  if (row.transaction_key)
    rows.push(["결제사 거래번호", text(row.transaction_key)]);
  if (row.transfer_proof) rows.push(["송금 증빙", text(row.transfer_proof)]);
  // 자동 취소 실패 신청에 지연배상금을 보낸 줄이다(REV-02#1.18). 환불금액과 따로 보이고 계좌번호는 끝 네 자리만 온다.
  const late = lateCompensationSentSchema.safeParse(row.late_compensation);
  if (late.success) {
    rows.push(
      ["지연배상금", formatWon(late.data.amount)],
      ["지연배상금 송금일", formatDateTimeDotted(late.data.sent_at)],
      [
        "지연배상금 받은 계좌",
        `${late.data.bank} ${late.data.account_masked} ${late.data.holder}`,
      ],
      ["지연배상금 처리자", late.data.by_name ?? ""],
    );
  }
  // 신청에서 온 줄은 그 신청의 관리자 메모를 처리 메모로 보인다(REV-04#6.2). 수동처리 줄은 메모가 없다.
  if (row.admin_memo) rows.push(["처리 메모", text(row.admin_memo)]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="sm:max-w-[28rem]">
        <DialogHeader>
          <DialogTitle>상세 정보</DialogTitle>
          <DialogDescription className="sr-only">
            환불 처리 대장 한 줄의 내용을 봅니다.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid gap-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 text-sm">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </DialogContentBox>
    </Dialog>
  );
}
