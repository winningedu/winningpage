import { createContext, useContext } from "react";

// 지금 열린 메뉴에서 쓰기 동작(등록, 수정, 삭제, 저장)을 보여도 되는지.
// AdminLayout 이 권한 맵으로 정해 내려 주고, 섹션 화면은 이 값으로 쓰기 버튼을 감춘다.
// 기본값이 false 라 공급자 밖에서는 쓰기를 닫는다(fail-closed).
const SectionEditAccessContext = createContext(false);

export const SectionEditAccessProvider = SectionEditAccessContext.Provider;

export function useCanEditSection(): boolean {
  return useContext(SectionEditAccessContext);
}

// 다른 메뉴의 수정 권한. 한 화면의 버튼이 다른 메뉴 권한으로 막히는 API 를 부를 때 쓴다(예: 대장의 완료 처리는 refundRequests).
// 공급자 밖에서는 모두 닫는다(fail-closed).
const MenuEditAccessContext = createContext<(menuKey: string) => boolean>(
  () => false,
);

export const MenuEditAccessProvider = MenuEditAccessContext.Provider;

export function useCanEditMenu(menuKey: string): boolean {
  return useContext(MenuEditAccessContext)(menuKey);
}
