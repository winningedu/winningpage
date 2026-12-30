// 콘솔은 푸터 없이 사이트 헤더만 쓴다. 헤더가 position:fixed(h-16)라 그 높이만큼 내려 그린다.

import { Outlet } from "react-router";
import Header from "@/components/Header";
import { site } from "@/config/site";
import PremiumHeader from "@/premium/Header";

export default function ConsoleHeaderFrame() {
  return (
    <>
      {/* 컨설턴트의 알림함 링크는 프리미엄 헤더에 있다(NOTI-007). */}
      {site.features.premiumSite ? <PremiumHeader /> : <Header />}
      <div className="console-frame-body pt-16">
        <Outlet />
      </div>
    </>
  );
}
