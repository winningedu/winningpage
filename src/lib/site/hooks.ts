// 사이트 공개 콘텐츠 서버 호출(/api/site/*)의 react-query 훅. 응답은 shared/site 의 zod 스키마로 읽는다.
// 옛 화면은 마운트할 때 한 번만 읽고 실패해도 다시 시도하지 않았다. 같은 동작을 지키려고 포커스 재조회와 재시도를 끈다.

import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { bannersResponse } from "../../../shared/site/banners.js";
import { companyNewsResponse } from "../../../shared/site/company-news.js";
import { companyNewsPreviewsResponse } from "../../../shared/site/company-news-previews.js";
import { couponsResponse } from "../../../shared/site/coupons.js";
import { faqsResponse } from "../../../shared/site/faqs.js";
import { footerOperatorImagesResponse } from "../../../shared/site/footer-operator-images.js";
import { galleriesResponse } from "../../../shared/site/galleries.js";
import { homeMentorsResponse } from "../../../shared/site/home-mentors.js";
import { homeSectionCopyResponse } from "../../../shared/site/home-section-copy.js";
import { homeSideBannersResponse } from "../../../shared/site/home-side-banners.js";
import { matchedTenantIdsResponse } from "../../../shared/site/matched-tenant-ids.js";
import { noticePreviewsResponse } from "../../../shared/site/notice-previews.js";
import { noticesResponse } from "../../../shared/site/notices.js";
import { pageContentResponse } from "../../../shared/site/page-content.js";
import { pageContentsResponse } from "../../../shared/site/page-contents.js";
import { popupsResponse } from "../../../shared/site/popups.js";
import { premiumBookPagesResponse } from "../../../shared/site/premium-book-pages.js";
import { productsResponse } from "../../../shared/site/products.js";
import { programCategoriesResponse } from "../../../shared/site/program-categories.js";
import { termsResponse } from "../../../shared/site/terms.js";
import { universityAcceptancesResponse } from "../../../shared/site/university-acceptances.js";
import { ApiError, api } from "../http/client";
import { supabase } from "../supabase";

const ONCE = { refetchOnWindowFocus: false, retry: false } as const;

/** 조회 실패를 콘솔에 남긴다(화면은 빈 자료로 그린다). 옛 화면의 오류 로그를 그대로 지킨다. */
export function useQueryErrorLog(error: Error | null, label: string) {
  useEffect(() => {
    if (error) console.error(label, error);
  }, [error, label]);
}

interface Gate {
  enabled?: boolean;
}

export function useBanners({ enabled = true }: Gate = {}) {
  return useQuery({
    queryKey: ["site", "banners"],
    queryFn: ({ signal }) =>
      api.get("site/banners", { signal }).json(bannersResponse),
    enabled,
    ...ONCE,
  });
}

export function useProgramCategories({ enabled = true }: Gate = {}) {
  return useQuery({
    queryKey: ["site", "program-categories"],
    queryFn: ({ signal }) =>
      api
        .get("site/program-categories", { signal })
        .json(programCategoriesResponse),
    enabled,
    ...ONCE,
  });
}

/** today 는 브라우저 시간대의 오늘(YYYY-MM-DD)이다. 노출 기간 판정을 서버가 이 날짜로 한다. */
export function usePopups(today: string) {
  return useQuery({
    queryKey: ["site", "popups", today],
    queryFn: ({ signal }) =>
      api
        .get("site/popups", { searchParams: { today }, signal })
        .json(popupsResponse),
    ...ONCE,
  });
}

export function useHomeSideBanners(
  today: string,
  { enabled = true }: Gate = {},
) {
  return useQuery({
    queryKey: ["site", "home-side-banners", today],
    queryFn: ({ signal }) =>
      api
        .get("site/home-side-banners", { searchParams: { today }, signal })
        .json(homeSideBannersResponse),
    enabled,
    ...ONCE,
  });
}

export function useUniversityAcceptances({ enabled = true }: Gate = {}) {
  return useQuery({
    queryKey: ["site", "university-acceptances"],
    queryFn: ({ signal }) =>
      api
        .get("site/university-acceptances", { signal })
        .json(universityAcceptancesResponse),
    enabled,
    ...ONCE,
  });
}

export function useCompanyNewsPreviews(limit: number) {
  return useQuery({
    queryKey: ["site", "company-news-previews", limit],
    queryFn: ({ signal }) =>
      api
        .get("site/company-news-previews", { searchParams: { limit }, signal })
        .json(companyNewsPreviewsResponse),
    ...ONCE,
  });
}

export function useNoticePreviews(limit: number) {
  return useQuery({
    queryKey: ["site", "notice-previews", limit],
    queryFn: ({ signal }) =>
      api
        .get("site/notice-previews", { searchParams: { limit }, signal })
        .json(noticePreviewsResponse),
    ...ONCE,
  });
}

export function useCompanyNews() {
  return useQuery({
    queryKey: ["site", "company-news"],
    queryFn: ({ signal }) =>
      api.get("site/company-news", { signal }).json(companyNewsResponse),
    ...ONCE,
  });
}

export function useNotices({ enabled = true }: Gate = {}) {
  return useQuery({
    queryKey: ["site", "notices"],
    queryFn: ({ signal }) =>
      api.get("site/notices", { signal }).json(noticesResponse),
    enabled,
    ...ONCE,
  });
}

export function useGalleries() {
  return useQuery({
    queryKey: ["site", "galleries"],
    queryFn: ({ signal }) =>
      api.get("site/galleries", { signal }).json(galleriesResponse),
    ...ONCE,
  });
}

export function useHomeSectionCopyRows() {
  return useQuery({
    queryKey: ["site", "home-section-copy"],
    queryFn: ({ signal }) =>
      api
        .get("site/home-section-copy", { signal })
        .json(homeSectionCopyResponse),
    ...ONCE,
  });
}

/** withConsent 가 참이면 동의 확인 칸(consent_confirmed)까지 읽는다(스쿨멘토 홈만). */
export function useHomeMentorRows(
  withConsent: boolean,
  { enabled = true }: Gate = {},
) {
  return useQuery({
    queryKey: ["site", "home-mentors", withConsent],
    queryFn: ({ signal }) =>
      api
        .get("site/home-mentors", {
          searchParams: withConsent ? { consent: "1" } : {},
          signal,
        })
        .json(homeMentorsResponse),
    enabled,
    ...ONCE,
  });
}

export function useFaqs() {
  return useQuery({
    queryKey: ["site", "faqs"],
    queryFn: ({ signal }) =>
      api.get("site/faqs", { signal }).json(faqsResponse),
    ...ONCE,
  });
}

/** 슬러그에 맞는 활성 페이지 한 건. 서버의 404 는 "그런 페이지 없음"이라 null 로 바꾼다. */
export function usePageContent(slug: string | undefined) {
  return useQuery({
    queryKey: ["site", "page-content", slug],
    queryFn: async ({ signal }) => {
      try {
        return await api
          .get("site/page-content", {
            searchParams: { slug: slug ?? "" },
            signal,
          })
          .json(pageContentResponse);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    enabled: slug !== undefined && slug !== "",
    ...ONCE,
  });
}

export function usePageContents() {
  return useQuery({
    queryKey: ["site", "page-contents"],
    queryFn: ({ signal }) =>
      api.get("site/page-contents", { signal }).json(pageContentsResponse),
    ...ONCE,
  });
}

/** codes 는 쉼표로 이은 약관 코드다. */
export function useTermRows(codes: string) {
  return useQuery({
    queryKey: ["site", "terms", codes],
    queryFn: ({ signal }) =>
      api
        .get("site/terms", { searchParams: { codes }, signal })
        .json(termsResponse),
    ...ONCE,
  });
}

export function useFooterOperatorImages() {
  return useQuery({
    queryKey: ["site", "footer-operator-images"],
    queryFn: ({ signal }) =>
      api
        .get("site/footer-operator-images", { signal })
        .json(footerOperatorImagesResponse),
    ...ONCE,
  });
}

export function usePremiumBookPageRows() {
  return useQuery({
    queryKey: ["site", "premium-book-pages"],
    queryFn: ({ signal }) =>
      api
        .get("site/premium-book-pages", { signal })
        .json(premiumBookPagesResponse),
    ...ONCE,
  });
}

export function useCoupons() {
  return useQuery({
    queryKey: ["site", "coupons"],
    queryFn: ({ signal }) =>
      api.get("site/coupons", { signal }).json(couponsResponse),
    ...ONCE,
  });
}

export function useProductRows(serviceKey: string | null | undefined) {
  return useQuery({
    queryKey: ["site", "products", serviceKey ?? null],
    queryFn: ({ signal }) =>
      api
        .get("site/products", {
          searchParams: serviceKey ? { serviceKey } : {},
          signal,
        })
        .json(productsResponse),
    ...ONCE,
  });
}

/**
 * 로그인 사용자가 소속으로 확인받을 수 있는 tenant id 목록. 세션이 없으면 서버를 부르지 않고 빈 목록으로 확정한다
 * (비로그인은 소속 한정 노출을 전부 숨기는 것이 정책이라 결과가 같다). scope 는 사용자가 바뀔 때 이전 값을 쓰지 않게 하는 키다.
 * 사용자가 바뀌어도 이전 값이 남지 않도록 캐시를 오래 두지 않는다.
 */
export function useMatchedTenantIdList(
  studentProfileId: string | null,
  { enabled = true, scope = null }: Gate & { scope?: string | null } = {},
) {
  return useQuery({
    queryKey: ["site", "matched-tenant-ids", studentProfileId, scope],
    queryFn: async ({ signal }) => {
      const { data } = await supabase.auth.getSession();
      if (!data?.session) return [];
      const res = await api
        .get("site/matched-tenant-ids", {
          searchParams: studentProfileId ? { studentProfileId } : {},
          signal,
        })
        .json(matchedTenantIdsResponse);
      return res.ids;
    },
    enabled,
    gcTime: 0,
    ...ONCE,
  });
}
