export interface PackageComponentLine {
  label: string;
  quantity: string;
  listPrice: number;
}

/** 결제 전 화면이 보이는 패키지 상품 하나의 구성 */
export interface PackageGroup {
  productId: string;
  name: string;
  components: PackageComponentLine[];
  componentTotal: number;
  /** 개별 정가 합계가 정상가보다 클 때의 차이 */
  bundleDiscount: number;
}
