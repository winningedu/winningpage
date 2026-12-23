import { useMutation } from "@tanstack/react-query";
import {
  type reapplyRefundBody,
  reapplyRefundResponse,
} from "@winning/shared/mypage/refund.js";
import type { z } from "zod";
import MyPageModalShell from "@/components/mypage/MyPageModalShell";
import ModalFooter from "@/components/mypage/modal/ModalFooter";
import { ApiError, api } from "@/lib/http/client";

interface RefundReapplyModalProps {
  request: { id: number; order_name?: string | null } | null;
  onClose: () => void;
  onSaved: () => void;
}

const ERROR_TEXT: Record<string, string> = {
  WC026: "환불 신청을 찾을 수 없어요.",
  WC027: "이 환불을 다시 신청할 권한이 없어요.",
  WC168: "다시 신청할 수 없는 환불이에요. 목록을 새로 확인해 주세요.",
};
const UNKNOWN_ERROR_TEXT = "신청하지 못했어요. 잠시 후 다시 시도해 주세요.";

// 반려한 자동 취소 실패 신청을 다시 신청하는 모달(REV-02#1, 학부모, 학생 마이페이지). 시안 없음. 노출 문구는 위닝 확인이 필요하다.
export default function RefundReapplyModal({
  request,
  onClose,
  onSaved,
}: RefundReapplyModalProps) {
  const reapply = useMutation({
    mutationFn: (json: z.input<typeof reapplyRefundBody>) =>
      api.post("mypage/refund-reapply", { json }).json(reapplyRefundResponse),
    onSuccess: onSaved,
  });

  if (!request) return null;

  const close = () => {
    reapply.reset();
    onClose();
  };

  return (
    <MyPageModalShell
      open
      onClose={close}
      size="sm"
      title="환불을 다시 신청할까요?"
      subtitle="앞서 낸 환불 신청이 반려됐어요. 다시 신청하면 결제 금액 전액의 환불을 새로 접수해요."
      footer={
        <ModalFooter
          buttons={[
            {
              key: "close",
              label: "닫기",
              variant: "neutral",
              onClick: close,
            },
            {
              key: "reapply",
              label: reapply.isPending ? "신청 중..." : "다시 신청하기",
              variant: "primary",
              disabled: reapply.isPending,
              onClick: () => reapply.mutate({ refund_request_id: request.id }),
            },
          ]}
        />
      }
    >
      <div className="px-6">
        <p className="mt-6 break-keep wrap-anywhere text-[0.9375rem] font-semibold text-ink">
          {request.order_name}
        </p>
        {reapply.error && (
          <p className="mt-4 text-[0.8125rem] text-error">
            {(reapply.error instanceof ApiError &&
              ERROR_TEXT[reapply.error.code]) ||
              UNKNOWN_ERROR_TEXT}
          </p>
        )}
      </div>
    </MyPageModalShell>
  );
}
