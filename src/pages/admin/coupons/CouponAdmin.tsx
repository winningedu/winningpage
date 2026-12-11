import { Navigate, Route, Routes } from "react-router";
import AutoCouponPage from "@/pages/admin/coupons/AutoCouponPage";
import CodeCouponPage from "@/pages/admin/coupons/CodeCouponPage";
import CouponFormPage from "@/pages/admin/coupons/CouponFormPage";
import CouponGrants from "@/pages/admin/coupons/CouponGrants";
import CouponHistory from "@/pages/admin/coupons/CouponHistory";
import CouponList from "@/pages/admin/coupons/CouponList";
import DesignatedCouponPage from "@/pages/admin/coupons/DesignatedCouponPage";
import { COUPONS_PATH } from "@/pages/admin/coupons/paths";

// 어드민 "쿠폰관리". 화면마다 주소가 있어 새로고침과 뒤로가기가 그대로 동작한다.
// 섹션 라우트가 coupons/* 라 아래 Routes 가 나머지 경로를 맡는다.
export default function CouponAdmin() {
  return (
    <Routes>
      <Route index element={<CouponList />} />
      <Route path="new" element={<CouponFormPage />} />
      <Route path="new/designated" element={<DesignatedCouponPage />} />
      <Route path="new/auto" element={<AutoCouponPage />} />
      <Route path=":id/auto" element={<AutoCouponPage />} />
      <Route path="new/code" element={<CodeCouponPage />} />
      <Route path=":id/code" element={<CodeCouponPage />} />
      <Route path=":id/edit" element={<CouponFormPage />} />
      <Route path=":id/designated" element={<DesignatedCouponPage />} />
      <Route path=":id/history" element={<CouponHistory />} />
      <Route path=":id/grants" element={<CouponGrants />} />
      <Route path="*" element={<Navigate to={COUPONS_PATH} replace />} />
    </Routes>
  );
}
