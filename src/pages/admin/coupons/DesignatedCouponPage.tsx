import {
  DESIGNATED_TITLE,
  SETTING_GROUP_TITLES,
} from "@/pages/admin/coupons/copy";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";

// 지정 발행 쿠폰 등록(CPN-02)과 수정(CPN-04). 목록에서 새 창으로 연다.
export default function DesignatedCouponPage() {
  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">{DESIGNATED_TITLE}</h1>
      <SettingGroup title={SETTING_GROUP_TITLES.basic} />
      <SettingGroup title={SETTING_GROUP_TITLES.benefit} />
      <SettingGroup title={SETTING_GROUP_TITLES.operation} />
    </>
  );
}
