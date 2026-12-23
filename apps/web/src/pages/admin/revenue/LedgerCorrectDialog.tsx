// 환불 처리 대장 정정(REV-04#8). 송금하지 못한 현금처리중 줄을 음수 정정 줄로 거두므로 사유를 꼭 받는다.

import { REFUND_CORRECTION_REASON_MAX } from "@winning/shared/refund/contract.js";
import { useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

interface LedgerCorrectDialogProps {
  pending: boolean;
  onSubmit: (reason: string) => void;
  onClose: () => void;
}

export default function LedgerCorrectDialog({
  pending,
  onSubmit,
  onClose,
}: LedgerCorrectDialogProps) {
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="sm:max-w-[28rem]">
        <DialogHeader>
          <DialogTitle>대장 줄 정정</DialogTitle>
          <DialogDescription>
            송금하지 못한 줄을 거두는 음수 정정 줄이 하나 더해집니다. 원래 줄은
            정정 상태로 남고, 신청에서 온 줄이면 신청이 승인으로 돌아갑니다.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="정정 사유"
          maxLength={REFUND_CORRECTION_REASON_MAX}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setInvalid(false);
          }}
        />
        {invalid && (
          <p role="alert" className="text-sm text-red-600">
            정정 사유를 입력해주세요.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            취소
          </Button>
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              if (reason.trim() === "") setInvalid(true);
              else onSubmit(reason);
            }}
          >
            정정하기
          </Button>
        </DialogFooter>
      </DialogContentBox>
    </Dialog>
  );
}
