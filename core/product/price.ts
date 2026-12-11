// 상품 판매가 계산(PRD-02#11, #12). 화면은 미리 보여 주고 서버는 저장할 때 같은 계산으로 다시 정한다.

/** 할인한 판매가의 하한(원). 토스페이먼츠 카드, 간편결제, 가상계좌의 최소 결제금액 가운데 가장 높은 값이다. */
export const MIN_SALE_PRICE = 200;

/** 할인율(1~99 정수 %, 없으면 null)을 적용한 판매가. 원 단위 미만은 내린다. */
export function salePrice(
  listPrice: number,
  discountRate: number | null,
): number {
  if (discountRate === null) return listPrice;
  return Math.floor((listPrice * (100 - discountRate)) / 100);
}
