import { site } from "@/config/site";
import { useAppSettingBool } from "@/lib/admission/hooks";

/**
 * app_settings.signup_enabled 게이트(WC074) - 가입 CTA 노출 여부.
 *
 * 반환값이 null인 동안(조회 전/로딩 중)에는 호출부가 CTA를 렌더하지 않아야 한다
 * - 게이트가 false인데 잠깐 CTA가 보였다 사라지는 번쩍임을 막기 위함이다(폴백
 * 상수로 true를 가정하지 않는다). 실제 가입 차단은 requireSignupEnabledMiddleware
 * (routeMiddleware.ts)가 라우트 단에서 이미 강제하므로, 이 훅은 CTA 노출만
 * 책임진다.
 *
 * 같은 값을 쓰는 화면이 여럿이어도 react-query 캐시를 나눠 써서 한 번만 읽는다
 * (Header/MobileNavDrawer처럼 렌더 빈도가 높은 곳에서도 재조회가 반복되지 않는다).
 */
export function useSignupEnabled(): boolean | null {
  const enabled = useAppSettingBool("signup_enabled").data ?? null;
  // 프리미엄 사이트는 본 사이트에서 가입하므로 가입 버튼을 두지 않는다(COM-019).
  return site.features.premiumSite ? false : enabled;
}
