// 오른쪽 아래 팝업(NOTI-001, NOTI-005). 대상 사이트와 역할은 서버가 거른다.

import { bannerTodayYmd } from "@/components/landing/bannerVisibility";
import { useAuth } from "@/context/AuthProvider";
import { usePremiumPopups } from "@/premium/api";

export default function Popup() {
  const { session } = useAuth();
  const { data } = usePremiumPopups(session?.user.id, bannerTodayYmd());
  const popup = data?.items.find(
    (item) => item.image_url || item.mobile_image_url,
  );
  if (!popup) return null;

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
      className="fixed right-6 bottom-6 z-60 w-85 max-w-[calc(100%-2rem)] overflow-hidden rounded-2xl bg-white shadow-2xl"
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
    </aside>
  );
}
