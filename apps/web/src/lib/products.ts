// 상품/서비스 조회 — 신뢰 소스는 Supabase `products` 테이블 하나뿐이다.
// 프론트 코드에는 가격 데이터를 하드코딩/폴백하지 않는다(사용자 요구: "가격표가
// 프론트에 있으면 안 된다"). 조회 실패 시에도 임의의 가격을 지어내지 말고
// 호출부가 loading/error 상태를 그대로 사용자에게 안내해야 한다.

import { ymdIn } from "@winning/core/time/day.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import type {
  addonProduct,
  productsItem,
  serviceGroup,
  serviceProduct,
} from "@winning/shared/site/products.js";
import { useCallback, useEffect, useMemo } from "react";
import type { z } from "zod";
import { site } from "@/config/site";
import { useAuthOptional } from "@/context/AuthProvider";
import { useMatchedTenantIdList, useProductRows } from "@/lib/site/hooks";

// 화면 모델 타입. 결제 화면까지 여러 곳이 이 경로에서 가져다 쓴다.
export type ServiceProduct = z.output<typeof serviceProduct>;
export type AddonProduct = z.output<typeof addonProduct>;
export type ServiceGroup = z.output<typeof serviceGroup>;

// 행 모양은 서버 응답 계약(packages/shared/site/products.ts)이다. 쓰는 칸의 뜻은 아래와 같다.
//   is_orderable  false 여도 카탈로그에는 보이되 셀프서브 결제는 불가(supabase/migrations/20260825000000_products_is_orderable.sql).
//   tenant_id, sale_ends_at  소속 한정 상품 축(supabase/migrations/20260901050440). filterOrgProducts 가 쓴다.
//   display_ends_on  노출 마감 일자(달력 날짜). 소속 한정 상품은 이 날짜가 지나면 내린다.
//   addon_only  true 면 이용 중인 서비스에만 붙는 추가 이용권(row23). 서비스 카탈로그에는 넣지 않고 addons 로 따로 돌려준다.
type ProductRow = z.output<typeof productsItem>;

const NO_TENANT_IDS: string[] = [];

// Supabase products 행 → 서비스별 그룹 구조로 변환
function groupProducts(rows: ProductRow[] | null | undefined): {
  services: ServiceGroup[];
  addons: AddonProduct[];
} {
  const addons: AddonProduct[] = [];
  const map = new Map<string, ServiceGroup>();
  // site.features.hiddenPrograms에 든 신규 서비스(service_key가 program key와 같다)는
  // 가격표, 신청, 결제 카탈로그 어디에도 나오지 않게 여기서 한 번에 뺀다.
  const hidden: readonly string[] = site.features.hiddenPrograms;
  (rows || []).forEach((r) => {
    if (hidden.includes(r.service_key)) return;
    const product: ServiceProduct = {
      id: r.id,
      name: r.name,
      listPrice: r.list_price,
      price: r.price,
      badge: r.badge,
      recommended: !!r.is_recommended,
      isOrderable: r.is_orderable === true,
      tenantId: r.tenant_id,
      saleEndsAt: r.sale_ends_at,
      displayEndsOn: r.display_ends_on,
    };
    if (r.addon_only === true) {
      addons.push({
        ...product,
        serviceKey: r.service_key,
        serviceName: r.service_name,
      });
      return;
    }
    if (!map.has(r.service_key)) {
      map.set(r.service_key, {
        key: r.service_key,
        name: r.service_name,
        desc: r.service_desc || "",
        // Number.isFinite는 타입가드가 아니므로 typeof로 좁혀야 삼항의 true 분기가 number로 좁혀진다.
        order:
          typeof r.service_sort_order === "number" &&
          Number.isFinite(r.service_sort_order)
            ? r.service_sort_order
            : 99,
        products: [],
      });
    }
    map.get(r.service_key)?.products.push(product);
  });
  return {
    services: Array.from(map.values()).sort((a, b) => a.order - b.order),
    addons,
  };
}

// products 조회 훅. serviceKey를 넘기면 해당 서비스 상품만 조회한다(전체가 필요하면
// 인자 없이 호출). 주문 불가 상품도 isOrderable=false 로 포함된다(위 fetchProducts
// 주석 참고). 반환: { services, addons, loading, error, refetch }
// - addons: addon_only 상품(추가 이용권). 이용권 보유 판정은 호출부 몫이다.
// - services: 서비스별 그룹 배열(빈 배열이면 로딩/에러가 아닌 이상 "조회된 상품 없음"을 뜻함)
// - error: 조회 실패 시 Error 객체, 정상이면 null
// - refetch: 실패/빈 결과 시 재시도용
export function useProducts(serviceKey?: string | null) {
  const { data, error, isFetching, refetch } = useProductRows(serviceKey);
  useEffect(() => {
    if (error) console.warn("products 조회 실패:", error.message);
  }, [error]);
  const grouped = useMemo(() => groupProducts(data?.items), [data]);
  const retry = useCallback(() => {
    refetch();
  }, [refetch]);

  // 다시 읽는 동안은 loading 이고 이전 오류는 지운다.
  return {
    services: grouped.services,
    addons: grouped.addons,
    loading: isFetching,
    error: isFetching ? null : error,
    refetch: retry,
  };
}

// fn_matched_tenant_ids(2026-09-01, supabase/migrations/20260901050440. tenant
// 전환으로 fn_matched_org_codes 대체) 호출 훅 — 로그인 사용자가 소속으로 확인받을
// 수 있는 tenant_id(uuid) 목록(본인 + 연결된(approved) 상대 전원 +
// p_student_profile_id 로 지정된, 호출자와 연결된 학생)을 반환한다. authenticated
// 전용 RPC라 비로그인 상태에서 호출하면 42501(permission denied)이 나므로, 세션이
// 없으면 RPC 자체를 부르지 않고 빈 배열로 확정한다(비로그인은 org 상품 전부
// 숨김이 정책이라 결과도 같다). loaded=false 인 동안은 ids가 아직 신뢰할 수 있는
// 값이 아니다 — 호출부가 이 시점에 필터링하면 org 상품이 일시적으로 사라졌다
// 나타나는 깜빡임/오탐이 생길 수 있다.
export function useMatchedTenantIds(studentProfileId?: string | null) {
  // 사용자별로 따로 읽는다(S5, S12). 로그인 확인이 끝나기 전에는 조회하지 않는다.
  const auth = useAuthOptional();
  const { data, error, isPending } = useMatchedTenantIdList(
    studentProfileId ?? null,
    { enabled: auth?.isReady ?? true, scope: auth?.user?.id ?? null },
  );
  useEffect(() => {
    if (error) console.warn("fn_matched_tenant_ids 조회 실패:", error.message);
  }, [error]);
  // 조회 중이거나 실패하면 일반 고객으로 보지 않는다. 빈 ids 만으로는 판단하지 않는다.
  return {
    ids: data?.ids ?? NO_TENANT_IDS,
    isGeneralCustomer: data?.isGeneralCustomer ?? false,
    loaded: !isPending,
  };
}

// org 한정 상품(products.tenant_id) 노출 필터 — 각 화면(StudentEnrollmentRequest,
// ParentCheckout, PricingSelling 등)이 useProducts 로 받은 서비스 그룹에 이 필터를
// 한 번 더 적용한다(정본은 여전히 DB — fn_request_enrollment/fn_parent_create_
// enrollment 가 서버에서 재검증한다, 이 필터는 표시 전용). 규칙: tenant_id 가
// 없으면 노출, 있으면 matchedTenantIds 에 포함되고 sale_ends_at 이 없거나 아직
// 지나지 않았고 display_ends_on 이 없거나 보는 사람 시간대의 오늘 이후일 때만
// 노출한다(마감 일자 당일 포함 여부는 정해지지 않아 당일은 내리지 않는다). 필터 후 상품이 하나도 남지 않은 서비스 그룹은
// 통째로 뺀다(카탈로그에 빈 섹션을 보여주지 않는다).
export function filterOrgProducts(
  services: ServiceGroup[],
  matchedTenantIds: string[],
): ServiceGroup[] {
  const matched = new Set(matchedTenantIds);
  const today = ymdIn(new Date(), browserTimeZone());
  return services
    .map((service) => ({
      ...service,
      products: service.products.filter((p) => {
        if (!p.tenantId) return true;
        if (!matched.has(p.tenantId)) return false;
        if (p.saleEndsAt && new Date(p.saleEndsAt).getTime() <= Date.now()) {
          return false;
        }
        if (p.displayEndsOn && p.displayEndsOn < today) return false;
        return true;
      }),
    }))
    .filter((service) => service.products.length > 0);
}
