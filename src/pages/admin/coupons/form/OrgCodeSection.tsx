import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useCouponList } from "@/pages/admin/coupons/api";
import { orgRowErrors } from "@/pages/admin/coupons/form";
import Field from "@/pages/admin/coupons/form/Field";
import type {
  CouponSectionProps,
  OrgCodeRowForm,
} from "@/pages/admin/coupons/types";

const BLANK_ROW: OrgCodeRowForm = {
  tenant_id: "",
  code: "",
  max_redemptions: "",
};

// 기관 공용 코드(CPN-05#5): 기관마다 공용 코드와 기관별 한도를 넣는다. 한도를 비우면 총 발행 수량만 따른다.
// 등록을 눌러 본 뒤(errors.org_codes 가 있을 때)에만 줄 아래에 글을 알린다.
export default function OrgCodeSection({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  const tenants = useCouponList().data?.tenants ?? [];
  const rowErrors = errors.org_codes ? orgRowErrors(form) : [];

  const change = (index: number, values: Partial<OrgCodeRowForm>) =>
    patch({
      org_codes: form.org_codes.map((row, i) =>
        i === index ? { ...row, ...values } : row,
      ),
    });

  return (
    <div className="flex flex-col gap-3">
      {form.org_codes.map((row, index) => (
        <fieldset
          // biome-ignore lint/suspicious/noArrayIndexKey: 줄에는 따로 이름표가 없고 순서가 곧 정체다.
          key={index}
          className="flex flex-col gap-2 rounded-lg border p-3"
        >
          <legend className="px-1 text-sm font-semibold">{`기관 공용 코드 ${index + 1}`}</legend>
          <div className="flex flex-col gap-1">
            <NativeSelect
              aria-label="기관"
              value={row.tenant_id}
              onChange={(e) => change(index, { tenant_id: e.target.value })}
              className="w-full [&>select]:h-9"
            >
              <option value="">기관을 골라 주세요</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name}
                </option>
              ))}
            </NativeSelect>
            {rowErrors[index]?.tenant_id && (
              <p className="text-xs text-destructive">
                {rowErrors[index]?.tenant_id}
              </p>
            )}
          </div>
          <Field
            label="공용 코드"
            value={row.code}
            error={rowErrors[index]?.code}
            onChange={(e) => change(index, { code: e.target.value })}
          />
          <Field
            label="기관별 한도"
            type="text"
            inputMode="numeric"
            placeholder="무제한"
            value={row.max_redemptions}
            error={rowErrors[index]?.max_redemptions}
            onChange={(e) => change(index, { max_redemptions: e.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="self-end underline"
            onClick={() =>
              patch({ org_codes: form.org_codes.filter((_, i) => i !== index) })
            }
          >
            기관 삭제
          </Button>
        </fieldset>
      ))}
      {errors.org_codes && (
        <p className="text-xs text-destructive">{errors.org_codes}</p>
      )}
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="self-start underline"
        onClick={() => patch({ org_codes: [...form.org_codes, BLANK_ROW] })}
      >
        기관 추가
      </Button>
    </div>
  );
}
