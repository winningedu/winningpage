// 상품 목록 칸 표시 함수. 화면과 엑셀 내려받기가 같은 계산을 쓴다.

import { formatDate } from "#core/time/format.js";
import type { AdminProduct } from "@/pages/admin/products/api";

/** 소속 라벨. 노출 범위 입력과 목록이 같은 글자를 쓴다(PRD-01#10.1). */
export function tenantLabel(tenant: { code: string; name: string }): string {
  return `${tenant.code} | ${tenant.name}`;
}

/** 정상가 대비 할인율(반올림한 정수 %). 할인이 없으면 null. */
export function discountRate(listPrice: number, price: number): number | null {
  if (listPrice <= 0 || price >= listPrice) return null;
  return Math.round(((listPrice - price) / listPrice) * 100);
}

export function moneyText(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

export function discountText(listPrice: number, price: number): string {
  const rate = discountRate(listPrice, price);
  return rate === null ? "-" : `${rate}%`;
}

/** 판매가 칸. 할인이 있을 때만 금액을 보이고 없으면 하이픈이다. */
export function salePriceText(listPrice: number, price: number): string {
  return discountRate(listPrice, price) === null ? "-" : moneyText(price);
}

/** 상태 칸. 보이지만 결제를 막은 상품(is_orderable=false)은 "제공 예정"이다. */
export function statusText(isActive: boolean, isOrderable: boolean): string {
  if (!isActive) return "숨김";
  return isOrderable ? "판매 중" : "제공 예정";
}

/** 등록 시각을 보는 사람의 브라우저 시간대 날짜 'YYYY. MM. DD' 로 보인다. tz 는 테스트용이다. */
export function registeredDateText(instant: string, tz?: string): string {
  return formatDate(instant, tz).replaceAll("-", ". ");
}

// 목록의 상품명. 패키지는 첫 구성 상품 이름 뒤에 "외 N개"를 붙인다(PRD-01#9).
// 구성 상품 id 가 없는 옛 패키지는 저장된 이름이다.
export function listName(product: AdminProduct, items: AdminProduct[]) {
  const [first, ...rest] = product.components;
  const lead = items.find((item) => item.id === first?.component_product_id);
  if (!product.is_bundle || !lead) return product.name;
  return rest.length === 0 ? lead.name : `${lead.name} 외 ${rest.length}개`;
}
