export type ProductStatus = "selling" | "payment_closed" | "hidden";

// 패키지 등록 화면에서 고르거나 저장돼 있는 구성 하나. 칸 값은 입력한 글자 그대로다.
export interface ComponentDraft {
  programKey: string;
  productId: string | null;
  months: string;
  quota: string;
  listPrice: string;
}
