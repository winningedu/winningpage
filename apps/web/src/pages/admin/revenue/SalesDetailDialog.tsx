import { useQuery } from "@tanstack/react-query";
import { DialogContentBox } from "@/components/DialogContentBox";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  type RevenueRow,
  revenueItemContactQuery,
} from "@/pages/admin/revenue/api";
import { formatMoney, formatPaidAt } from "@/pages/admin/revenue/format";
import {
  approvalLabel,
  paymentMethodLabel,
} from "@/pages/admin/revenue/paymentDisplay";

interface SalesDetailDialogProps {
  row: RevenueRow;
  timeZone: string;
  onClose: () => void;
}

// REV-01#16.2 "매출 상세". 목록 칸을 그대로 보이되 연락처는 전체 번호다(#16.3).
export default function SalesDetailDialog({
  row,
  timeZone,
  onClose,
}: SalesDetailDialogProps) {
  const contact = useQuery(revenueItemContactQuery(row.order_item_id));
  const phone = contact.isPending
    ? "불러오는 중"
    : (contact.data?.payer_phone ?? "-");

  const fields = [
    ["결제 일시", row.paid_at ? formatPaidAt(row.paid_at, timeZone) : "-"],
    ["결제자", row.payer_name || row.payer_email || "-"],
    ["연락처", phone],
    ["이용 서비스", row.item_name || "-"],
    ["이용 학생", row.student_name || "-"],
    ["정상가", formatMoney(Number(row.list_amount || 0))],
    ["할인가", formatMoney(Number(row.discount_amount || 0))],
    ["판매가", formatMoney(Number(row.paid_amount || 0))],
    ["결제수단", paymentMethodLabel(row)],
    ["승인번호", approvalLabel(row)],
    ["상태", row.status_word ?? "-"],
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>매출 상세</DialogTitle>
          <DialogDescription>선택한 결제 한 건의 항목입니다.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {fields.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {contact.isError && (
          <p role="alert" className="text-sm text-destructive">
            연락처를 불러오지 못했습니다.
          </p>
        )}
      </DialogContentBox>
    </Dialog>
  );
}
