// 환불 신청 상세(REV-02-1#1). 주문번호, 수강자명, 환불신청금액, 신청사유, 신청일시, 상태, 신청자, 결제한 사람을 보이고 반려된 건은 반려사유도 보인다. 관리자 메모는 여기서 고친다(REV-02-1#2).

import { useQuery } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { DialogContentBox } from "@/components/DialogContentBox";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import LateCompensationSection from "@/pages/admin/revenue/LateCompensationSection";
import RefundMemoField from "@/pages/admin/revenue/RefundMemoField";
import { refundDetailQuery } from "@/pages/admin/revenue/refundApi";
import {
  formatWon,
  isRefundClosed,
  REFUND_STATUS_OPTIONS,
} from "@/pages/admin/revenue/refundStatus";

interface RefundDetailDialogProps {
  refundRequestId: number;
  /** 환불 신청 메뉴의 수정 권한. 없으면 메모를 읽기만 한다. */
  canEdit: boolean;
  onClose: () => void;
}

export default function RefundDetailDialog({
  refundRequestId,
  canEdit,
  onClose,
}: RefundDetailDialogProps) {
  const { data: detail } = useQuery(refundDetailQuery(refundRequestId));
  const rows: [string, string][] = detail
    ? [
        ["주문번호", detail.order_id],
        ["수강자명", detail.student_name ?? ""],
        ["환불신청금액", formatWon(detail.amount)],
        ["신청사유", detail.reason ?? ""],
        ["신청일시", formatDateTimeDotted(detail.created_at)],
        [
          "상태",
          REFUND_STATUS_OPTIONS.find((option) => option.value === detail.status)
            ?.label ?? detail.status,
        ],
        [
          "신청자",
          `${detail.requester_name ?? ""} (${detail.requester_role === "student" ? "학생" : "학부모"})`,
        ],
        ["결제한 사람", detail.payer_name ?? ""],
        ...(detail.account_parent_named
          ? ([
              ["계좌 명의", "학부모 명의 계좌"],
              ["결제한 학생 휴대폰", detail.payer_phone ?? "없음"],
            ] as [string, string][])
          : []),
        ...(detail.status === "rejected"
          ? ([["반려사유", detail.reject_reason ?? ""]] as [string, string][])
          : []),
      ]
    : [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="sm:max-w-[28rem]">
        <DialogHeader>
          <DialogTitle>환불 신청 상세</DialogTitle>
          <DialogDescription className="sr-only">
            환불 신청 한 건의 내용을 보고 관리자 메모를 남깁니다.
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
        {detail?.late_compensation && (
          <LateCompensationSection
            refundRequestId={refundRequestId}
            late={detail.late_compensation}
            completed={detail.status === "completed"}
            canEdit={canEdit}
          />
        )}
        {detail && (
          <RefundMemoField
            refundRequestId={refundRequestId}
            savedMemo={detail.admin_memo}
            editable={canEdit && !isRefundClosed(detail)}
          />
        )}
      </DialogContentBox>
    </Dialog>
  );
}
