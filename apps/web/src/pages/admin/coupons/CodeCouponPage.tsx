import { CODE_TITLE, SETTING_GROUP_TITLES } from "@/pages/admin/coupons/copy";
import {
  codeErrors,
  codeForm,
  designatedPayload,
  rowToForm,
} from "@/pages/admin/coupons/form";
import BasicSection from "@/pages/admin/coupons/form/BasicSection";
import BenefitSection from "@/pages/admin/coupons/form/BenefitSection";
import CodeShapeSection from "@/pages/admin/coupons/form/CodeShapeSection";
import CouponSettingScreen from "@/pages/admin/coupons/form/CouponSettingScreen";
import DraftCouponLoader from "@/pages/admin/coupons/form/DraftCouponLoader";
import OperationSection from "@/pages/admin/coupons/form/OperationSection";
import OrgCodeSection from "@/pages/admin/coupons/form/OrgCodeSection";
import SettingGroup from "@/pages/admin/coupons/form/SettingGroup";

// 코드 발행 쿠폰 등록(new/code)과 수정(:id/code). 목록에서 새 창으로 연다(CPN-05#1).
// 고객사가 말한 "코드발행기"는 따로 두지 않고 이 화면에 합친다.
export default function CodeCouponPage() {
  return (
    <DraftCouponLoader
      accepts={(row) =>
        row.is_draft &&
        (row.code_shape === "random" || row.code_shape === "org")
      }
    >
      {(id, row) => (
        <CouponSettingScreen
          key={id}
          id={id}
          title={CODE_TITLE}
          initial={row ? () => rowToForm(row) : codeForm}
          errorsOf={codeErrors}
          payloadOf={designatedPayload}
        >
          {(props) => (
            <>
              <SettingGroup title={SETTING_GROUP_TITLES.basic}>
                <BasicSection
                  {...props}
                  target={
                    <>
                      <CodeShapeSection {...props} />
                      {props.form.code_shape === "org" && (
                        <OrgCodeSection {...props} />
                      )}
                    </>
                  }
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
