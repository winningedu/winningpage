import { MIN_SALE_PRICE } from "@winning/core/product/price.js";
import type { AdminProduct } from "@/pages/admin/products/api";
import {
  DISPLAY_PERIOD_IDS,
  displayPeriodErrors,
  storedStatus,
} from "@/pages/admin/products/commonFields";
import type {
  ComponentDraft,
  ProductStatus,
} from "@/pages/admin/products/types";

export interface PackageValues {
  categoryKey: string;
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

// 카테고리와 상품명 칸의 id. 오류 열쇠이자 초점을 옮길 곳이다.
export const PACKAGE_FIELD_IDS = {
  category: "package-category",
  name: "package-name",
} as const;

const textOrEmpty = (value: number | null) =>
  value === null ? "" : String(value);

// 폼이 처음 보여 주는 값. 수정은 저장된 값이다(PRD-04#1).
export function initialValues(
  product: AdminProduct | undefined,
): PackageValues {
  if (!product) {
    return {
      categoryKey: "",
      name: "",
      summary: "",
      custom: false,
      tenantId: null,
      startsOn: "",
      endsOn: "",
      components: [],
      listPrice: "",
      price: "",
      status: "selling",
      // null 은 아무것도 고르지 않은 처음 상태이고 그대로 등록하면 OFF 다.
      recommended: null,
    };
  }
  return {
    categoryKey: product.service_key,
    name: product.name,
    summary: product.badge ?? "",
    custom: product.tenant_id !== null,
    tenantId: product.tenant_id,
    startsOn: product.display_starts_on ?? "",
    endsOn: product.display_ends_on ?? "",
    components: product.components.map((component) => ({
      programKey: component.program_key,
      productId: component.component_product_id,
      months: textOrEmpty(component.duration_months),
      quota: textOrEmpty(component.session_quota),
      listPrice: String(component.list_price),
    })),
    listPrice: String(product.list_price),
    price: String(product.price),
    status: storedStatus(product),
    recommended: product.is_recommended,
  };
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

// 판매가격은 직접 넣고 정상가보다 클 수 없다(PRD-04#10).
function priceError(listPrice: string, price: string) {
  if (!WON.test(price)) return "판매가격을 작성해주세요.";
  if (Number(price) < MIN_SALE_PRICE) {
    return `판매가격은 ${MIN_SALE_PRICE}원보다 적을 수 없어요.`;
  }
  if (WON.test(listPrice) && Number(price) > Number(listPrice)) {
    return "판매가격은 정상가보다 클 수 없어요.";
  }
  return null;
}

// 비었거나 맞지 않는 칸. 열쇠는 칸의 id 이고 화면 순서대로 담아 첫 칸에 초점을 옮긴다.
export function packageErrors(values: PackageValues): Record<string, string> {
  const errors: Record<string, string> = {};
  if (values.categoryKey === "") {
    errors[PACKAGE_FIELD_IDS.category] = "카테고리를 선택해주세요";
  }
  if (values.name.trim() === "") {
    errors[PACKAGE_FIELD_IDS.name] = "상품명을 작성해주세요";
  }
  if (values.components.length === 0) {
    errors["package-components"] = "패키지에 추가할 상품을 추가해주세요.";
  }
  for (const component of values.components) {
    Object.assign(errors, componentErrors(component));
  }
  if (values.custom && values.tenantId === null) {
    errors["package-tenant"] = "소속을 선택해주세요.";
  }
  const period = displayPeriodErrors(values.startsOn, values.endsOn);
  if (period.startsOn) errors[DISPLAY_PERIOD_IDS.startsOn] = period.startsOn;
  if (period.endsOn) errors[DISPLAY_PERIOD_IDS.endsOn] = period.endsOn;
  if (!WON.test(values.listPrice)) {
    errors["package-list-price"] = "정상가를 작성해주세요.";
  }
  const price = priceError(values.listPrice, values.price);
  if (price) errors["package-price"] = price;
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
