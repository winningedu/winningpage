// 카카오 연결 해제 모달. 비밀번호가 있으면 확인만 받고(비밀번호 재확인 없음), 없으면 해제할 수 없다고 알린다.

import { KAKAO_ERROR } from "@winning/shared/auth/kakao.js";
import { Link } from "react-router";
import MyPageModalShell from "@/components/mypage/MyPageModalShell";
import { useToast } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import { useKakaoUnlink } from "@/lib/kakao/api";
import { KAKAO_COPY } from "@/lib/kakao/copy";

interface KakaoUnlinkModalProps {
  hasPassword: boolean;
  onClose: () => void;
}

const BODY_CLASS =
  "px-6 pt-4 pb-2 text-center text-[0.875rem] leading-[1.6] break-keep text-ink-sub";
const GHOST_BUTTON_CLASS =
  "flex h-12 items-center justify-center rounded-xl bg-surface-footer text-[0.875rem] font-semibold text-ink-sub transition hover:bg-line/30 disabled:cursor-not-allowed disabled:opacity-60";
const PRIMARY_BUTTON_CLASS =
  "flex h-12 items-center justify-center rounded-xl bg-primary text-[0.875rem] font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-line";

export default function KakaoUnlinkModal({
  hasPassword,
  onClose,
}: KakaoUnlinkModalProps) {
  const toast = useToast();
  const unlink = useKakaoUnlink();

  // 상태가 비밀번호 없음이거나, 서버가 비밀번호 없음으로 막았으면 해제할 수 없다.
  const blocked =
    !hasPassword ||
    (unlink.error instanceof ApiError &&
      unlink.error.code === KAKAO_ERROR.UNLINK_NEEDS_PASSWORD);

  function handleUnlink() {
    unlink.mutate(undefined, {
      onSuccess: () => {
        onClose();
        toast.success(KAKAO_COPY.unlinked);
      },
    });
  }

  if (blocked) {
    return (
      <MyPageModalShell
        open
        onClose={onClose}
        title={KAKAO_COPY.unlinkBlockedTitle}
        footer={
          <div className="grid grid-cols-2 gap-2 px-6 py-5">
            <button
              type="button"
              onClick={onClose}
              className={GHOST_BUTTON_CLASS}
            >
              {KAKAO_COPY.close}
            </button>
            <Link to="/login/find-password" className={PRIMARY_BUTTON_CLASS}>
              {KAKAO_COPY.findPassword}
            </Link>
          </div>
        }
      >
        <p className={BODY_CLASS}>{KAKAO_COPY.unlinkBlockedBody}</p>
      </MyPageModalShell>
    );
  }

  return (
    <MyPageModalShell
      open
      onClose={onClose}
      title={KAKAO_COPY.unlinkTitle}
      footer={
        <div className="grid grid-cols-2 gap-2 px-6 py-5">
          <button
            type="button"
            onClick={onClose}
            disabled={unlink.isPending}
            className={GHOST_BUTTON_CLASS}
          >
            {KAKAO_COPY.cancel}
          </button>
          <button
            type="button"
            onClick={handleUnlink}
            disabled={unlink.isPending}
            className={PRIMARY_BUTTON_CLASS}
          >
            {unlink.isPending ? KAKAO_COPY.unlinking : KAKAO_COPY.rowUnlink}
          </button>
        </div>
      }
    >
      <p className={BODY_CLASS}>{KAKAO_COPY.unlinkBody}</p>
      {unlink.isError && (
        <p className="px-6 pb-2 text-center text-[0.8125rem] text-error">
          {KAKAO_COPY.unlinkFailed}
        </p>
      )}
    </MyPageModalShell>
  );
}
