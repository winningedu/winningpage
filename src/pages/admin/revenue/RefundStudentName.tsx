// 환불 신청 내역의 수강자명 칸(REV-02#7). 환불처리할 수 있는 건은 누르면 [환불처리]와 같은 환불 금액 계산이 열린다.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import RefundAmountDialog from "@/pages/admin/revenue/RefundAmountDialog";
import { refundActions } from "@/pages/admin/revenue/refundStatus";

interface RefundStudentNameProps {
  row: Record<string, unknown>;
  onChanged: () => void;
}

export default function RefundStudentName({
  row,
  onChanged,
}: RefundStudentNameProps) {
  const [open, setOpen] = useState(false);
  const name = row.student_name ? String(row.student_name) : "-";
  if (!refundActions(String(row.status)).includes("process")) return name;

  return (
    <>
      <Button
        type="button"
        variant="link"
        className="h-6 px-0 font-semibold underline underline-offset-2"
        onClick={() => setOpen(true)}
      >
        {name}
      </Button>
      {open && (
        <RefundAmountDialog
          refundRequestId={Number(row.id)}
          source="request"
          onClose={() => setOpen(false)}
          onChanged={onChanged}
        />
      )}
    </>
  );
}
