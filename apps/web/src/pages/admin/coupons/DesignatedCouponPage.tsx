import {
  DESIGNATED_TITLE,
  SETTING_GROUP_TITLES,
} from "@/pages/admin/coupons/copy";
import {
  designatedErrors,
  designatedForm,
  designatedPayload,
  rowToForm,
} from "@/pages/admin/coupons/form";
import BasicSection from "@/pages/admin/coupons/form/BasicSection";
import BenefitSection from "@/pages/admin/coupons/form/BenefitSection";
import CouponSettingScreen from "@/pages/admin/coupons/form/CouponSettingScreen";
import DraftCouponLoader from "@/pages/admin/coupons/form/DraftCouponLoader";
import OperationSection from "@/pages/admin/coupons/form/OperationSection";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";
import TargetSection from "@/pages/admin/coupons/form/TargetSection";

// 지정 발행 쿠폰 등록(new/designated)과 수정(:id/designated). 목록에서 새 창으로 연다.
// 수정은 임시저장 중인 쿠폰만 연다(CPN-01#13, CPN-04#1).
export default function DesignatedCouponPage() {
  return (
    <DraftCouponLoader accepts={(row) => row.is_draft}>
      {(id, row) => (
        <CouponSettingScreen
          key={id}
          id={id}
          title={DESIGNATED_TITLE}
          initial={row ? () => rowToForm(row) : designatedForm}
          errorsOf={designatedErrors}
          payloadOf={designatedPayload}
        >
          {(props) => (
            <>
              <SettingGroup title={SETTING_GROUP_TITLES.basic}>
                <BasicSection
                  {...props}
                  target={<TargetSection {...props} />}
                />
              </SettingGroup>
              <SettingGroup title={SETTING_GROUP_TITLES.benefit}>
                <BenefitSection {...props} />
              </SettingGroup>
              <SettingGroup title={SETTING_GROUP_TITLES.operation}>
                <OperationSection {...props} />
              </SettingGroup>
            </>
          )}
        </CouponSettingScreen>
      )}
    </DraftCouponLoader>
  );
}
