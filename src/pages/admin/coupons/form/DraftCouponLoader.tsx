import type { ReactNode } from "react";
import { Navigate, useParams } from "react-router";
import {
  type CouponRow,
  useCoupon,
  useLoadErrorToast,
} from "@/pages/admin/coupons/api";
import { FORM_KEYS } from "@/pages/admin/coupons/form";
import { COUPONS_PATH } from "@/pages/admin/coupons/paths";
import { AdminDetailSkeleton } from "@/pages/admin/shared/skeletons/AdminDetailSkeleton";

interface DraftCouponLoaderProps {
  // 이 화면에서 고치는 쿠폰이면 true. 아니면 목록으로 보낸다.
  accepts: (row: CouponRow) => boolean;
  // 등록 주소에는 둘 다 없다.
  children: (id?: string, row?: CouponRow) => ReactNode;
}

// 등록 화면은 바로 그리고, 수정 화면은 주소의 쿠폰을 읽은 뒤 그린다.
export default function DraftCouponLoader({
  accepts,
  children,
}: DraftCouponLoaderProps) {
  const { id } = useParams();
  const coupon = useCoupon(id);
  useLoadErrorToast(coupon.error);

  if (id === undefined) return children();
  if (!coupon.data) {
    if (coupon.error) return <Navigate to={COUPONS_PATH} replace />;
    return (
      <AdminDetailSkeleton
        rows={FORM_KEYS.length}
        label="쿠폰 정보를 불러오는 중입니다."
      />
    );
  }
  if (!accepts(coupon.data)) return <Navigate to={COUPONS_PATH} replace />;
  return children(id, coupon.data);
}
