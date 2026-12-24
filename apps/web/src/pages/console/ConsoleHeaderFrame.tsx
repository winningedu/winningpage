// 콘솔은 푸터 없이 사이트 헤더만 쓴다. 헤더가 position:fixed(h-16)라 그 높이만큼 내려 그린다.

import { Link, Outlet } from "react-router";
import Header from "@/components/Header";
import { site } from "@/config/site";
import { currentEntry } from "@/lib/premium-entry/state";
import { PREMIUM_INBOX_PATH } from "@/lib/premiumPaths";

export default function ConsoleHeaderFrame() {
  return (
    <>
      <Header />
      <div className="console-frame-body pt-16">
        {/* 컨설턴트는 프리미엄 홈에 가지 않아 알림함 링크를 여기에 둔다(NOTI-007). */}
        {/* 학생 계정에 들어간 동안 알림함은 콘솔로 되돌아가므로 링크를 감춘다. */}
        {site.features.premiumSite && !currentEntry() && (
          <Link
            to={PREMIUM_INBOX_PATH}
            className="block px-5 pt-3 text-right text-sm font-semibold underline print:hidden"
          >
            알림함
          </Link>
        )}
        <Outlet />
      </div>
    </>
  );
}
