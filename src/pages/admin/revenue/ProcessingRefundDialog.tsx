// 처리 중 수동처리 줄의 다시 시도와 실패로 닫기(REV-01#17). 결과 판정과 오류 문구는 서버가 정하고 화면은 그대로 보인다.

import { useMutation } from "@tanstack/react-query";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  failManualRefundAfterLookup,
  resumeManualRefund,
} from "./manualRefundApi";
import { toastRefundFailure } from "./refundFailure";

interface ProcessingRefundDialogProps {
  windowKey: string;
  onClose: () => void;
  onChanged: () => void;
}

export default function ProcessingRefundDialog({
  windowKey,
  onClose,
  onChanged,
}: ProcessingRefundDialogProps) {
  const resume = useMutation({
    mutationFn: () => resumeManualRefund(windowKey),
    onSuccess: () => {
      onChanged();
      onClose();
    },
    onError: (error) => toastRefundFailure("다시 시도 실패", error),
  });
  const fail = useMutation({
    mutationFn: () => failManualRefundAfterLookup(windowKey),
    onSuccess: () => {
      onChanged();
      onClose();
    },
    onError: (error) => toastRefundFailure("실패로 닫기 실패", error),
  });
  const busy = resume.isPending || fail.isPending;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="sm:max-w-[28rem]">
        <DialogHeader>
          <DialogTitle>처리 중인 수동처리</DialogTitle>
          <DialogDescription>
            저장된 내용 그대로 다시 시도하거나, 결제사에서 취소가 없는 것을
            확인한 뒤 실패로 닫을 수 있습니다.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => fail.mutate()}
          >
            실패로 닫기
          </Button>
          <Button type="button" disabled={busy} onClick={() => resume.mutate()}>
            다시 시도
          </Button>
        </DialogFooter>
      </DialogContentBox>
    </Dialog>
  );
}
