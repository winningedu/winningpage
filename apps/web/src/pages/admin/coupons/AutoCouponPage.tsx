import { AUTO_TITLE, SETTING_GROUP_TITLES } from "@/pages/admin/coupons/copy";
import {
  autoErrors,
  autoForm,
  autoPayload,
  isAutoIssued,
  rowToAutoForm,
} from "@/pages/admin/coupons/form";
import BasicSection from "@/pages/admin/coupons/form/BasicSection";
import BenefitSection from "@/pages/admin/coupons/form/BenefitSection";
import CouponSettingScreen from "@/pages/admin/coupons/form/CouponSettingScreen";
import DraftCouponLoader from "@/pages/admin/coupons/form/DraftCouponLoader";
import ExpirySection from "@/pages/admin/coupons/form/ExpirySection";
import IssueConditionSection from "@/pages/admin/coupons/form/IssueConditionSection";
import QuantityField from "@/pages/admin/coupons/form/QuantityField";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";
import UseLimitSection from "@/pages/admin/coupons/form/UseLimitSection";

// 자동발급 쿠폰 등록(new/auto)과 수정(:id/auto). 목록에서 새 창으로 연다(CPN-03#1).
// 수정은 임시저장 중인 자동발급 쿠폰만 연다(CPN-04#2).
export default function AutoCouponPage() {
  return (
    <DraftCouponLoader accepts={(row) => row.is_draft && isAutoIssued(row)}>
      {(id, row) => (
        <CouponSettingScreen
          key={id}
          id={id}
          title={AUTO_TITLE}
          initial={row ? () => rowToAutoForm(row) : autoForm}
          errorsOf={autoErrors}
          payloadOf={autoPayload}
        >
          {(props) => (
            <>
              <SettingGroup title={SETTING_GROUP_TITLES.basic}>
                <BasicSection
                  {...props}
                  target={<IssueConditionSection {...props} />}
                />
              </SettingGroup>
              <SettingGroup title={SETTING_GROUP_TITLES.benefit}>
                <BenefitSection {...props} />
              </SettingGroup>
              <SettingGroup title={SETTING_GROUP_TITLES.operation}>
                <ExpirySection {...props} />
                {/* 서비스 제공 쿠폰은 사용 횟수를 쓰지 않는다(CPN-03#8). */}
                {props.form.discount_type !== "service" && (
                  <UseLimitSection {...props} />
                )}
                <QuantityField {...props} />
              </SettingGroup>
            </>
          )}
        </CouponSettingScreen>
      )}
    </DraftCouponLoader>
  );
}
