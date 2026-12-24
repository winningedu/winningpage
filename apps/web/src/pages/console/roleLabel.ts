// 선생님 화면의 역할 이름(용어 표준). 화면마다 따로 적지 않고 여기서만 정한다.

export const HOMEROOM_ROLE_LABEL = "담임 선생님";
export const ADMIN_ROLE_LABEL = "전체 관리자";

/** 프리미엄 기관의 담임은 프리미엄 컨설턴트라 부른다. 사이트가 아니라 기관으로 가른다. */
export function homeroomRoleLabel(isPremium: boolean): string {
  return isPremium ? "프리미엄 컨설턴트" : HOMEROOM_ROLE_LABEL;
}
