// copy.md 4절: 카카오 계정에 인증된 이메일이 없어 카카오로 시작할 수 없다는 안내 창.
// 그 이메일로 가입한 계정이 있는지는 말하지 않는다.
import { DialogContentBox } from "@/components/DialogContentBox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { site } from "@/config/site";
import { KAKAO_COPY } from "@/lib/kakao/copy";

interface KakaoEmailDialogProps {
  open: boolean;
  onClose: () => void;
  onEmailSignup: () => void;
}

export default function KakaoEmailDialog({
  open,
  onClose,
  onEmailSignup,
}: KakaoEmailDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContentBox showCloseButton={false} className="gap-5 bg-white p-6">
        <DialogTitle className="text-lg font-bold text-ink-title">
          {KAKAO_COPY.emailUnverifiedTitle}
        </DialogTitle>
        <DialogDescription className="flex flex-col gap-1 break-keep text-sm text-ink">
          {KAKAO_COPY.emailUnverifiedBody.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </DialogDescription>
        <DialogFooter className="grid grid-flow-col auto-cols-fr gap-2">
          {!site.features.premiumSite && (
            <button
              type="button"
              onClick={onEmailSignup}
              className="h-12 rounded-xl bg-primary text-sm font-semibold text-white"
            >
              {KAKAO_COPY.emailSignup}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-12 rounded-xl bg-surface-footer text-sm font-semibold text-ink-sub"
          >
            {KAKAO_COPY.close}
          </button>
        </DialogFooter>
      </DialogContentBox>
    </Dialog>
  );
}
