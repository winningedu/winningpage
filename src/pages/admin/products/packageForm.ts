import type { ProductStatus } from "@/pages/admin/products/commonFields";
import type { ComponentDraft } from "@/pages/admin/products/types";

export interface PackageValues {
  name: string;
  summary: string;
  custom: boolean;
  tenantId: string | null;
  startsOn: string;
  endsOn: string;
  components: ComponentDraft[];
  listPrice: string;
  price: string;
  status: ProductStatus;
  recommended: boolean | null;
}

const POSITIVE_INTEGER = /^[1-9]\d*$/;
const WON = /^\d+$/;

export const componentFieldId = (programKey: string, key: string) =>
  `package-component-${programKey}-${key}`;

// 구성 칸의 빈 값과 맞지 않는 값. 열쇠는 칸의 id 이고 화면 순서대로 담는다.
function componentErrors(component: ComponentDraft) {
  const errors: Record<string, string> = {};
  const { programKey, months, quota, listPrice } = component;
  const monthsId = componentFieldId(programKey, "months");
  if (months === "" && quota === "") {
    errors[monthsId] = "이용기간이나 횟수를 넣어주세요.";
  } else if (months !== "" && !POSITIVE_INTEGER.test(months)) {
    errors[monthsId] = "1 이상의 정수를 넣어주세요.";
  }
  if (quota !== "" && !POSITIVE_INTEGER.test(quota)) {
    errors[componentFieldId(programKey, "quota")] =
      "1 이상의 정수를 넣어주세요.";
  }
  if (!WON.test(listPrice)) {
    errors[componentFieldId(programKey, "listPrice")] =
      "개별 정가를 작성해주세요.";
  }
  return errors;
}

export function packageErrors(values: PackageValues): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const component of values.components) {
    Object.assign(errors, componentErrors(component));
  }
  return errors;
}

const numberOrNull = (value: string) => (value === "" ? null : Number(value));

// 확인을 마친 칸 값을 서버 본문으로 바꾼다.
export function packageBody(values: PackageValues) {
  return {
    name: values.name,
    summary: values.summary,
    list_price: Number(values.listPrice),
    price: Number(values.price),
    tenant_id: values.custom ? values.tenantId : null,
    display_starts_on: values.startsOn || null,
    display_ends_on: values.endsOn || null,
    status: values.status,
    is_recommended: values.recommended ?? false,
    components: values.components.map((component) => ({
      product_id: component.productId,
      program_key: component.programKey,
      duration_months: numberOrNull(component.months),
      session_quota: numberOrNull(component.quota),
      list_price: Number(component.listPrice),
    })),
  };
}
