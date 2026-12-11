// 마이페이지 카카오 연결 행. 상태는 ProfileTab 이 읽어 넘기고, 읽지 못하면 이 행을 그리지 않는다.

import { useState } from "react";
import KakaoUnlinkModal from "@/components/mypage/KakaoUnlinkModal";
import ProfileField from "@/components/mypage/ProfileField";
import { kakaoStartFailureText, useKakaoStart } from "@/lib/kakao/api";
import { KAKAO_COPY } from "@/lib/kakao/copy";
import { rememberKakaoReturn } from "@/lib/kakao/flow";

interface KakaoRowProps {
  linked: boolean;
  hasPassword: boolean;
}

const TEXT_CLASS =
  "flex min-h-13 min-w-0 flex-1 items-center break-keep rounded-xl border border-line bg-surface-footer px-5 py-2 text-base text-ink-sub";
const BUTTON_CLASS =
  "h-13 shrink-0 whitespace-nowrap rounded-xl border border-line px-4 text-sm text-ink transition hover:bg-surface-card disabled:cursor-not-allowed disabled:opacity-50";

export default function KakaoRow({ linked, hasPassword }: KakaoRowProps) {
  const start = useKakaoStart();
  const [unlinkOpen, setUnlinkOpen] = useState(false);

  function handleLink() {
    // 카카오 동의 화면에서 돌아오면 마이페이지 내 정보 탭으로 온다.
    rememberKakaoReturn({ origin: "/mypage?tab=profile", redirect: null });
    start.mutate("link", {
      onSuccess: (authorizeUrl) => window.location.assign(authorizeUrl),
    });
  }

  // 성공한 뒤에는 화면이 넘어가는 동안 다시 누르지 못하게 둔다.
  const leaving = start.isPending || start.isSuccess;
  const buttonLabel = (() => {
    if (leaving) return KAKAO_COPY.leaving;
    return linked ? KAKAO_COPY.rowUnlink : KAKAO_COPY.rowLink;
  })();

  return (
    <>
      <ProfileField
        label={KAKAO_COPY.rowLabel}
        className="mb-5"
        helperText={
          start.isError ? kakaoStartFailureText(start.error) : undefined
        }
        actions={
          <button
            type="button"
            onClick={linked ? () => setUnlinkOpen(true) : handleLink}
            disabled={leaving}
            className={BUTTON_CLASS}
          >
            {buttonLabel}
          </button>
        }
      >
        <p className={TEXT_CLASS}>
          {linked ? KAKAO_COPY.rowLinked : KAKAO_COPY.rowNotLinked}
        </p>
      </ProfileField>
      {unlinkOpen && (
        <KakaoUnlinkModal
          hasPassword={hasPassword}
          onClose={() => setUnlinkOpen(false)}
        />
      )}
    </>
  );
}
