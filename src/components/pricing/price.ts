export interface CartLine {
  /** 없으면 판매가와 같다고 본다(서버 request-enrollment 와 같은 규칙) */
  listPrice: number | null | undefined;
  /** 판매가가 없는 상품은 호출부가 줄에 넣지 않는다 */
  price: number;
  quantity: number;
}

export interface CartTotals {
  listTotal: number;
  saleTotal: number;
  productDiscount: number;
}

/** 구매자 화면 금액 용어 */
export const PRICE_LABELS = {
  listTotal: "정가 합계",
  productDiscount: "장기이용 할인",
  coupon: "쿠폰 할인",
  total: "총 결제 금액",
  bundleDiscount: "묶음할인",
  packageDiscount: "패키지 할인",
} as const;

/**
 * 정가와 판매가로만 계산한 할인율(정수 %). 쿠폰은 넣지 않는다.
 * 부풀리지 않도록 내림하고, 할인이 없거나 0% 면 null.
 */
export function discountPercent(
  listPrice: number,
  price: number,
): number | null {
  if (listPrice <= 0 || price >= listPrice) return null;
  const percent = Math.floor(((listPrice - price) * 100) / listPrice);
  return percent > 0 ? percent : null;
}

/** 화면 표시용 합계. 서버가 다시 계산하고 그 값이 최종이다. */
export function cartTotals(lines: CartLine[]): CartTotals {
  let listTotal = 0;
  let saleTotal = 0;
  for (const line of lines) {
    listTotal += (line.listPrice || line.price) * line.quantity;
    saleTotal += line.price * line.quantity;
  }
  return {
    listTotal,
    saleTotal,
    productDiscount: Math.max(0, listTotal - saleTotal),
  };
}
