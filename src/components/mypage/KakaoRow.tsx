// 마이페이지 카카오 연결 행. 상태는 ProfileTab 이 읽어 넘기고, 읽지 못하면 이 행을 그리지 않는다.
import { KAKAO_COPY } from "@/lib/kakao/copy";
import ProfileField from "./ProfileField";

interface KakaoRowProps {
  linked: boolean;
}

const TEXT_CLASS =
  "flex min-h-13 min-w-0 flex-1 items-center break-keep rounded-xl border border-line bg-surface-footer px-5 py-2 text-base text-ink-sub";
const BUTTON_CLASS =
  "h-13 shrink-0 whitespace-nowrap rounded-xl border border-line px-4 text-sm text-ink transition hover:bg-surface-card disabled:cursor-not-allowed disabled:opacity-50";

export default function KakaoRow({ linked }: KakaoRowProps) {
  return (
    <ProfileField
      label={KAKAO_COPY.rowLabel}
      className="mb-5"
      actions={
        <button type="button" className={BUTTON_CLASS}>
          {linked ? KAKAO_COPY.rowUnlink : KAKAO_COPY.rowLink}
        </button>
      }
    >
      <p className={TEXT_CLASS}>
        {linked ? KAKAO_COPY.rowLinked : KAKAO_COPY.rowNotLinked}
      </p>
    </ProfileField>
  );
}
