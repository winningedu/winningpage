import { AUTO_TITLE, SETTING_GROUP_TITLES } from "@/pages/admin/coupons/copy";
import {
  autoForm,
  designatedErrors,
  designatedPayload,
} from "@/pages/admin/coupons/form";
import BasicSection from "@/pages/admin/coupons/form/BasicSection";
import BenefitSection from "@/pages/admin/coupons/form/BenefitSection";
import CouponSettingScreen from "@/pages/admin/coupons/form/CouponSettingScreen";
import ExpirySection from "@/pages/admin/coupons/form/ExpirySection";
import IssueConditionSection from "@/pages/admin/coupons/form/IssueConditionSection";
import QuantityField from "@/pages/admin/coupons/form/QuantityField";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";
import UseLimitSection from "@/pages/admin/coupons/form/UseLimitSection";

// 자동발급 쿠폰 등록(new/auto). 목록에서 새 창으로 연다(CPN-03#1).
export default function AutoCouponPage() {
  return (
    <CouponSettingScreen
      title={AUTO_TITLE}
      initial={autoForm}
      errorsOf={designatedErrors}
      payloadOf={designatedPayload}
    >
      {(props) => (
        <>
          <SettingGroup title={SETTING_GROUP_TITLES.basic}>
            <BasicSection {...props} target={<IssueConditionSection />} />
          </SettingGroup>
          <SettingGroup title={SETTING_GROUP_TITLES.benefit}>
            <BenefitSection {...props} />
          </SettingGroup>
          <SettingGroup title={SETTING_GROUP_TITLES.operation}>
            <ExpirySection {...props} />
            <UseLimitSection {...props} />
            <QuantityField {...props} />
          </SettingGroup>
        </>
      )}
    </CouponSettingScreen>
  );
}
