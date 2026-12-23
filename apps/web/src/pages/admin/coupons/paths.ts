// 어드민 쿠폰 섹션의 기준 경로. adminRoutes 의 섹션 키 coupons 와 같다.
export const COUPONS_PATH = "/admin/coupons";
// 등록 화면 주소에 붙이는 복제 원본 쿠폰 id.
export const COPY_SOURCE_PARAM = "from";

// 지정 발행 쿠폰 등록(CPN-02)과 수정(CPN-04) 화면. 새 창으로 연다.
export const NEW_DESIGNATED_PATH = `${COUPONS_PATH}/new/designated`;
export function designatedEditPath(id: string) {
  return `${COUPONS_PATH}/${id}/designated`;
}
// 자동발급 쿠폰 등록(CPN-03)과 수정(CPN-04#2) 화면. 새 창으로 연다.
export const NEW_AUTO_PATH = `${COUPONS_PATH}/new/auto`;
export function autoEditPath(id: string) {
  return `${COUPONS_PATH}/${id}/auto`;
}
// 코드 발행 쿠폰 등록(CPN-05)과 임시저장 중인 쿠폰의 수정 화면. 새 창으로 연다.
export const NEW_CODE_PATH = `${COUPONS_PATH}/new/code`;
export function codeEditPath(id: string) {
  return `${COUPONS_PATH}/${id}/code`;
}
export function openInNewWindow(path: string) {
  window.open(path, "_blank", "noopener,noreferrer");
}
