import type { footerOperatorImagesItem } from "@winning/shared/site/footer-operator-images.js";
import { useEffect, useMemo } from "react";
import type { z } from "zod";
import { useAuth } from "@/context/AuthProvider";
import {
  useFooterOperatorImages,
  useMatchedTenantIdList,
  useQueryErrorLog,
} from "@/lib/site/hooks";

export interface FooterOperatorImage {
  imageUrl: string;
  title: string;
}

type FooterImageRow = z.output<typeof footerOperatorImagesItem>;

/**
 * 정렬된 노출 행에서 푸터에 그릴 한 장을 고른다.
 * 내 소속 기관을 대상으로 한 행이 있으면 그 첫 행, 없으면 대상이 없는(공통) 첫 행,
 * 둘 다 없으면 null. 다른 기관 대상 행은 어떤 경우에도 고르지 않는다.
 */
export function selectFooterOperatorImage(
  rows: FooterImageRow[],
  matchedTenantIds: string[],
): FooterOperatorImage | null {
  const row =
    rows.find((r) => r.tenant_id && matchedTenantIds.includes(r.tenant_id)) ??
    rows.find((r) => r.tenant_id === null);
  return row ? { imageUrl: row.image_url, title: row.title } : null;
}

/**
 * footer_operator_images 의 노출 행(sort_order, id 순)을 1회 조회하고, 로그인한 회원이면
 * 소속 기관 목록과 합쳐 selectFooterOperatorImage 로 한 장을 고른다.
 * 해당하는 행이 없거나 조회 실패면 null이고, 푸터는 이미지 자리를 그리지 않는다.
 */
export function useFooterOperatorImage(): FooterOperatorImage | null {
  const { user, isReady } = useAuth();
  const userId = user?.id ?? null;
  const imagesQuery = useFooterOperatorImages();
  // 사용자별로 따로 읽어, 사용자가 바뀐 직후 이전 사용자의 값을 쓰지 않는다.
  const tenantsQuery = useMatchedTenantIdList(null, {
    enabled: isReady,
    scope: userId,
  });
  const imagesError = imagesQuery.error;
  const tenantsError = tenantsQuery.error;
  useQueryErrorLog(imagesError, "푸터 운영기관 이미지 조회 오류:");
  useEffect(() => {
    // 조회에 실패하면 소속이 없는 것으로 보고 공통 이미지를 보여 준다.
    if (tenantsError) {
      console.warn("fn_matched_tenant_ids 조회 실패:", tenantsError.message);
    }
  }, [tenantsError]);

  const rows = imagesQuery.data?.items;
  const tenantIds = tenantsQuery.data?.ids;
  const image = useMemo(
    () => selectFooterOperatorImage(rows ?? [], tenantIds ?? []),
    [rows, tenantIds],
  );

  if (imagesQuery.isPending || !isReady || tenantsQuery.isPending) return null;
  return image;
}
