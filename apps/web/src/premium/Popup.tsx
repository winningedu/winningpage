// 오른쪽 아래 팝업(NOTI-001, NOTI-005). 대상 사이트와 역할은 서버가 거른다.

import { useState } from "react";
import { bannerTodayYmd } from "@/components/landing/bannerVisibility";
import { useAuth } from "@/context/AuthProvider";
import { hidePopupToday, popupsForToday } from "@/lib/popups";
import { currentEntry } from "@/lib/premium-entry/state";
import { usePremiumPopups } from "@/premium/api";

export default function Popup() {
  const { session } = useAuth();
  // 학생 계정에 들어간 화면의 요청은 거절되므로 부르지 않는다. 진입은 문서를 새로 열어 시작한다.
  const userId = currentEntry() ? undefined : session?.user.id;
  const today = bannerTodayYmd();
  const { data } = usePremiumPopups(userId, today);
  const [closed, setClosed] = useState<string[]>([]);
  // 한 장씩 보인다. 닫으면 다음 장이 나온다.
  const popup = popupsForToday(data?.items ?? [], today).find(
    (item) => !closed.includes(item.id),
  );
  if (!popup) return null;
  const close = () => setClosed((ids) => [...ids, popup.id]);

  const image = (
    <picture>
      {popup.mobile_image_url && (
        <source media="(max-width: 48rem)" srcSet={popup.mobile_image_url} />
      )}
      <img
        src={popup.image_url || popup.mobile_image_url || undefined}
        alt={popup.title || "팝업"}
        className="w-full"
      />
    </picture>
  );

  return (
    <aside
      aria-label="공지 팝업"
      className="fixed right-6 bottom-6 z-60 w-85 max-w-[calc(100%-2rem)] overflow-hidden rounded-2xl bg-white shadow-2xl print:hidden"
    >
      {popup.url ? (
        <a
          href={popup.url}
          target={popup.open_new_window ? "_blank" : "_self"}
          rel={popup.open_new_window ? "noreferrer" : undefined}
        >
          {image}
        </a>
      ) : (
        image
      )}
      <div className="flex justify-between px-4 py-3 text-sm font-bold text-[#0f1e4a]">
        <button
          type="button"
          onClick={() => {
            hidePopupToday(popup.id);
            close();
          }}
        >
          오늘 하루 보지 않기
        </button>
        <button type="button" onClick={close}>
          닫기
        </button>
      </div>
    </aside>
  );
}
