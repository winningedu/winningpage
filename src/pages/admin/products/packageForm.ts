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
