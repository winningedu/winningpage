import { useQuery } from "@tanstack/react-query";
import { CHECKOUT_CODE } from "@winning/shared/checkout/codes.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { REQUEST_ENROLLMENT_CODE } from "@winning/shared/payment/request-enrollment.js";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import successCheck from "@/assets/checkout/success-check-60.svg";
import ConfirmModal from "@/components/checkout/ConfirmModal";
import { cartTotals, PRICE_LABELS } from "@/components/pricing/price";
import ServiceCatalog from "@/components/pricing/ServiceCatalog";
import { useAuth } from "@/context/AuthProvider";
import { formatKRW, SERVICE_NOTICES } from "@/data/pricingCatalog";
import { fetchEntitlement } from "@/lib/entitlement";
import { ApiError, hasSession } from "@/lib/http/client";
import { useMyProfile } from "@/lib/mypage/hooks";
import { getApprovedParentLink, linkCodeLabel } from "@/lib/parentLink";
import {
  filterOrgProducts,
  useMatchedTenantIds,
  useProducts,
} from "@/lib/products";
import AddonSection from "@/pages/checkout/AddonSection";
import { selfPurchaseQuery, useRequestEnrollment } from "@/pages/checkout/api";
import { TIME_ZONE_REQUIRED_TEXT } from "@/pages/checkout/CheckoutShared";

// 만 14세 이상 학생(decisions parent-student-payment (2)-1)에게는 같은 화면이 본인 결제 화면이다. 주문을 만들고 /checkout?order=<id> 에서
// 토스를 연다(학부모 연결, 동의 없음). 그 밖의 학생은 아래의 결제 요청 흐름 그대로다. 어느 쪽인지는 서버(GET /api/checkout/self-purchase)가 정하고,
// 못 읽으면 어느 버튼도 보이지 않는다.
//
// 학생 — 결제 요청(수강신청) 화면. Figma 실측 재작업(2026-08-12b, 팀 리드가
// get_design_context 로 직접 뽑은 전문 기준 — 이전 라운드는 Figma 접근 없이
// 산문 설명만으로 만들어져 폐기됐다). 3921:7066(선택) / 3921:7480(학부모
// 미연결 실패 모달) / 3921:7792(완료) 3개 상태를 한 컴포넌트 안에서 status
// 전환으로 담는다(팀 리드 지시 — 별도 라우트를 만들지 않는다). 여기서는
// 결제를 하지 않는다 — "요청"만 만들고 학부모가 마이페이지에서 수락+결제한다
// (sql/68·sql/69 제품 규칙 확정, ParentCheckout.jsx 상단 `?order=` 진입
// 규약 주석과 짝). /pricing 도 학생 로그인 시 이 컴포넌트를 그대로 재사용한다
// (Pricing.jsx 역할 분기 참고 — 화면을 두 벌 만들지 않는다).
//
// 상품 그룹핑 — 팀 리드 스펙 문구는 program_key(target/mentor/suhaeng/diagnose) 기준이지만
// 기존 조회 훅(apps/web/src/lib/products.js)은 service_key(goal/mentor/suhaeng/diagnose)로
// 그룹핑한다(Pricing.jsx 가 이미 이 훅을 그렇게 쓴다). dev DB 실측 결과 이 4개
// 서비스는 service_key ↔ program_key 가 1:1 대응이라(goal↔target, mentor↔mentor,
// suhaeng↔suhaeng, diagnose↔diagnose) 그룹 구성 결과가 동일하므로 기존 훅을 그대로
// 재사용한다. diagnose는 학습진단 유료 게이팅(20260821, 이용 요금 구조 최종본
// 20260806)으로 추가된 4번째 서비스다 — 회원가입 시 1회 무료 이후에만 이 결제
// 경로가 필요해진다.
//
// 카탈로그 필터 — 예전엔 여기 ALLOWED_SERVICE_KEYS 하드코딩 상수를 뒀는데
// ParentCheckout.tsx 가 같은 상수를 별도로 들고 있다 드리프트로 diagnose 가
// 한쪽에서 빠지는 버그가 났다(결제 차단). 이제 DB 컬럼 products.is_orderable 을
// 정본으로 쓴다(supabase/migrations/20260825000000). 주문 불가 상품은 카탈로그에
// 보이되 ServiceCatalog 가 선택을 막는다(콜멘토 제공 예정).

// row23 추가 이용권: products.addon_only 상품은 카탈로그 라디오와 따로 이 화면
// 아래쪽 AddonSection 에서 수량(1~10)으로 고른다. 마운트 시 addon 의 서비스별로
// check-service-access 를 물어 이용권이 있는(allowed) 서비스의 addon 만 보인다
// (조회 실패는 그 서비스 비노출로 흡수). 요청 body 에는 { id, quantity } 로 담고
// 합계에 가산한다. 서버(fn_request_enrollment WC067/WC068)가 정본이다.

// 그룹당 1개 선택 안내 — 시안 실측 문구(3921:7066, 목표관리·수행평가 섹션
// 하단에만 있고 콜멘토엔 없다 — 아래 렌더 조건 `products.length > 1`이 이를
// 자연스럽게 처리한다). apps/web/src/data/pricingCatalog.js 의 SINGLE_SELECT_NOTICE 와
// 다른 문구다 — 그 상수는 Pricing.jsx 전용 시안(1882 시리즈) 실측이고 이 화면은
// 별도 시안 노드(3921 시리즈)에서 뽑은 문구라 여기서만 쓰는 로컬 상수로 둔다.
// (주의: 팀 리드가 저해상도 스크린샷으로 "여러 옵션"이라 오독해 앞서 다르게
// 지시했었다 — 정본은 "여러 플랜"이다, 이번 실측으로 정정.)
const SINGLE_PLAN_NOTICE =
  "한 서비스 안에서 여러 플랜을 함께 고를 수 없어요. 플랜은 하나만 선택할 수 있어요.";

// 학부모 미연결 실패 모달(시안 3921:7480) 본문 — 시안 원문 그대로(3줄 줄바꿈
// 유지). 제목의 시안 오타(마침표 뒤 쉼표)는 정정했다(사용자 확정).
const failModalBody = () => (
  <>
    아직 연결된 학부모 계정이 없어요.
    <br />
    마이페이지에 있는 내 {linkCodeLabel()}를
    <br />
    학부모님께 알려드리면 결제 요청을 보낼 수 있어요.
  </>
);

// 서버 제출 실패(학부모 미연결 이외의 사유). 제목은 학부모 미연결 모달과 같다.
const GENERIC_SUBMIT_FAIL = {
  title: "결제 요청에 실패했어요.",
  body: "잠시 후 다시 시도해 주세요.",
};

// 본인 결제 주문을 만들지 못한 경우.
const SELF_FAIL = {
  title: "결제를 시작하지 못했어요.",
  body: GENERIC_SUBMIT_FAIL.body,
};
const SELF_TIME_ZONE_FAIL = {
  title: SELF_FAIL.title,
  body: TIME_ZONE_REQUIRED_TEXT,
};
const SELF_ADDON_FAIL = {
  title: SELF_FAIL.title,
  body: "이용 중인 서비스의 추가 이용권만 결제할 수 있어요.",
};

// 이용권이 없는 서비스의 추가 이용권을 요청한 경우(409 addon_requires_live_grant).
const ADDON_REQUIRES_GRANT_FAIL = {
  title: GENERIC_SUBMIT_FAIL.title,
  body: "이용 중인 서비스의 추가 이용권만 요청할 수 있어요.",
};

// WC043(fn_request_enrollment 의 중복 open 요청 게이트, sql/71) 응답 —
// 같은 학생, 학부모 쌍에 이미 응답 대기 중인 요청이 있다는 뜻이다.
const DUPLICATE_REQUEST_FAIL = {
  title: "이미 진행 중인 결제 요청이 있어요.",
  body: "학부모님의 확인을 기다리고 있어요. 마이페이지에서 요청 현황을 확인해 주세요.",
};

interface SelectedItem {
  id: string;
  serviceKey: string;
  serviceName: string;
  name: string;
  listPrice: number;
  price: number;
}

interface SubmitError {
  title: string;
  body: string;
}

interface CompletedOrder {
  id: string;
  amount: number;
  parentName: string | null;
}

export default function StudentEnrollmentRequest() {
  const navigate = useNavigate();
  const {
    services: filteredServices,
    addons,
    loading,
    error,
    refetch,
  } = useProducts();

  // org 한정 상품 노출 필터(2026-09-01) — 학생 본인 기준(fn_matched_tenant_ids 를
  // 인자 없이 호출 → 본인 + 연결된 학부모의 소속). 표시 전용, 정본은
  // fn_request_enrollment 의 서버 재검증(apps/api/_routes/payment/request-enrollment.ts WC064 매핑).
  const { ids: matchedTenantIds } = useMatchedTenantIds();
  const orgFilteredServices = useMemo(
    () => filterOrgProducts(filteredServices, matchedTenantIds),
    [filteredServices, matchedTenantIds],
  );

  // 서비스별 단일 선택: { [serviceKey]: productId } — Pricing.jsx 와 동일 규칙
  // (그룹당 1개, 서로 다른 그룹은 동시 선택 가능).
  const [selected, setSelected] = useState<Record<string, string>>({});
  // 세션은 AuthProvider(전역 단일 구독)에서 읽는다(명세 B-3 §4).
  const { user } = useAuth();

  const requestEnrollment = useRequestEnrollment();
  const selfPurchase = useQuery({
    ...selfPurchaseQuery(),
    enabled: Boolean(user),
  });
  const paysSelf = selfPurchase.data?.eligible === true;
  // 생년월일이 비어 있으면 서버가 만 14세 이상인지 확인할 수 없어 학생 혼자 결제하지 못한다. 읽기 전이나 실패 때는 안내하지 않는다.
  const profile = useMyProfile(Boolean(user));
  const missingBirthDate =
    profile.data !== undefined && profile.data.birth_date === null;

  // 이용권을 보유한 서비스의 addon 만 노출한다. 판정 불가(null)와 실패는 비노출.
  const [liveServiceKeys, setLiveServiceKeys] = useState<string[]>([]);
  const [addonQuantities, setAddonQuantities] = useState<
    Record<string, number>
  >({});
  useEffect(() => {
    if (!user) return undefined;
    let alive = true;
    const keys = Array.from(new Set(addons.map((a) => a.serviceKey)));
    (async () => {
      const results = await Promise.all(
        keys.map(async (key) => {
          try {
            return (await fetchEntitlement(key)).allowed === true ? key : null;
          } catch {
            return null;
          }
        }),
      );
      if (!alive) return;
      setLiveServiceKeys(results.filter((k): k is string => k !== null));
    })();
    return () => {
      alive = false;
    };
  }, [user, addons]);
  const liveAddons = useMemo(
    () =>
      addons.filter(
        (a) => a.isOrderable && liveServiceKeys.includes(a.serviceKey),
      ),
    [addons, liveServiceKeys],
  );
  const addonItems = liveAddons
    .filter((a) => (addonQuantities[a.id] ?? 0) >= 1)
    .map((a) => ({
      id: a.id,
      quantity: addonQuantities[a.id] ?? 0,
      listPrice: a.listPrice ?? 0,
      price: a.price ?? 0,
    }));

  const [submitting, setSubmitting] = useState(false);
  // 제출 중인 버튼이 본인 결제인지(true) 학부모 결제 요청인지(false). 두 버튼이 함께 보일 때 문구를 구분한다.
  const [submittingSelf, setSubmittingSelf] = useState(false);
  const [showFailModal, setShowFailModal] = useState(false);
  // { title, body } | null — 학부모 미연결 이외의 서버 제출 실패(일반 오류/중복 요청).
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  // null = 선택 화면, {id, amount} = 완료 화면(시안 3921-7792).
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(
    null,
  );

  const hasNoServices = Boolean(error) || filteredServices.length === 0;

  function toggle(serviceKey: string, productId: string) {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[serviceKey] === productId) delete next[serviceKey];
      else next[serviceKey] = productId;
      return next;
    });
  }

  // radiogroup 키보드 처리(Escape 해제·화살표 이동·roving tabindex)는
  // ServiceCatalog.tsx(handleRadioKeyDown)로 이전했다 — PricingSelling.tsx와
  // 이 화면이 같은 상호작용 규약을 공유하므로 컴포넌트 하나로 통합했다
  // (2026-08-21 ServiceCatalog 추출, 사용자 지시).

  const selectedItems = useMemo(() => {
    const items: SelectedItem[] = [];
    orgFilteredServices.forEach((service) => {
      const pid = selected[service.key];
      if (!pid) return;
      const product = service.products.find((p) => p.id === pid);
      // 주문 불가 상품은 어떤 경로로 selected 에 들어와도 요청과 합계에 넣지 않는다.
      if (!product?.isOrderable) return;
      items.push({
        id: product.id,
        serviceKey: service.key,
        serviceName: service.name,
        name: product.name,
        // 다운스트림 합계 계산(listTotal/subtotal)이 이미 `|| 0` 폴백을 쓰므로
        // null/undefined를 0으로 정규화해도 값 의미는 동일하다.
        listPrice: product.listPrice ?? 0,
        price: product.price ?? 0,
      });
    });
    return items;
  }, [orgFilteredServices, selected]);

  const { saleTotal, productDiscount } = cartTotals([
    ...selectedItems.map((item) => ({ ...item, quantity: 1 })),
    ...addonItems,
  ]);

  const hasSelection = selectedItems.length > 0 || addonItems.length > 0;
  const canSubmit = hasSelection && !submitting;

  async function handleSubmit(self: boolean) {
    if (!canSubmit || !user) return;
    setSubmitting(true);
    setSubmittingSelf(self);
    // id 만 보낸다, parentProfileId, 금액류는 서버가 신뢰하지 않고 무시한다
    // (apps/api/_routes/payment/request-enrollment.ts 신뢰 경계 주석 참고).
    const items = [
      ...selectedItems.map((i) => ({ id: i.id })),
      ...addonItems.map((i) => ({ id: i.id, quantity: i.quantity })),
    ];
    try {
      if (self) {
        await startSelfPayment(items);
        return;
      }

      // 학부모 연결 판정 — 버튼은 처음부터 비활성화하지 않는다(시안 B는 "시도 후
      // 실패" 모달이다, 팀 리드 지시). 연결이 없으면 여기서 모달을 띄우고 중단한다.
      // (서버도 같은 판정을 다시 한다 — 이 클라이언트 조회는 UX 용이고, 신뢰
      // 경계는 apps/api/_routes/payment/request-enrollment.ts 다.)
      const parentLink = await getApprovedParentLink(user.id);
      if (!parentLink) {
        setShowFailModal(true);
        return;
      }

      // 로그인 세션이 없으면 서버를 부르지 않고 같은 실패 모달을 띄운다.
      if (!(await hasSession())) {
        setShowFailModal(true);
        return;
      }

      let created: Awaited<ReturnType<typeof requestEnrollment.mutateAsync>>;
      try {
        created = await requestEnrollment.mutateAsync({ items });
      } catch (error) {
        const code = error instanceof ApiError ? error.code : "";
        if (code === REQUEST_ENROLLMENT_CODE.NO_LINKED_PARENT) {
          setShowFailModal(true);
        } else if (code === REQUEST_ENROLLMENT_CODE.ADDON_REQUIRES_LIVE_GRANT) {
          setSubmitError(ADDON_REQUIRES_GRANT_FAIL);
        } else if (code === REQUEST_ENROLLMENT_CODE.DUPLICATE_OPEN_REQUEST) {
          setSubmitError(DUPLICATE_REQUEST_FAIL);
        } else {
          setSubmitError(GENERIC_SUBMIT_FAIL);
        }
        return;
      }

      // 서버가 실제로 만든 주문의 id/금액을 그대로 쓴다(표시가는 서버 신뢰값).
      setCompletedOrder({
        id: created.orderId,
        amount: created.amount,
        parentName: created.parentName,
      });
    } finally {
      setSubmitting(false);
    }
  }

  // 본인 결제: 주문을 만들고 결제 화면으로 간다. 약관 동의, 미성년자 취소 고지, 토스 결제창은 그 화면(StudentCheckout)이 맡는다.
  async function startSelfPayment(items: { id: string; quantity?: number }[]) {
    try {
      const created = await requestEnrollment.mutateAsync({
        items,
        selfPurchase: true,
      });
      navigate(`/checkout?order=${created.orderId}`);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "";
      if (code === REQUEST_ENROLLMENT_CODE.ADDON_REQUIRES_LIVE_GRANT) {
        setSubmitError(SELF_ADDON_FAIL);
      } else if (code === PROBLEM_CODE.TIME_ZONE_REQUIRED) {
        setSubmitError(SELF_TIME_ZONE_FAIL);
      } else if (
        error instanceof ApiError &&
        code === CHECKOUT_CODE.STUDENT_AGE_NOT_ELIGIBLE
      ) {
        // 화면을 연 뒤 생년월일이나 시간대가 바뀐 경우다. 서버 문구를 보이고 버튼을 다시 판정한다.
        setSubmitError({ title: SELF_FAIL.title, body: error.detail });
        void selfPurchase.refetch();
      } else {
        setSubmitError(SELF_FAIL);
      }
    }
  }

  // 완료 화면으로 넘어갈 때 맨 위로 올린다. 요청 폼은 상품 목록이 길어 대부분
  // 아래쪽까지 스크롤한 상태에서 제출하는데, 라우트 이동이 아니라 같은 페이지의
  // 상태 전환이라 브라우저가 스크롤 위치를 그대로 유지한다 — 그러면 완료 화면의
  // 제목이 화면 밖에 있어 "아무 일도 안 일어난" 것처럼 보인다.
  useEffect(() => {
    if (!completedOrder) return;
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [completedOrder]);

  // 화면 3 — 완료(시안 3921:7792). 헤더/푸터는 렌더하지 않는다 — SiteLayout
  // (App.jsx 의 /checkout·/pricing 공통 레이아웃 라우트)이 이미 전역으로 감싼다.
  if (completedOrder) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white px-5 py-16 lg:px-50 lg:py-25">
        <div className="flex w-full flex-col items-center gap-10 lg:gap-perf-inset">
          <div className="flex flex-col items-center gap-5">
            <img
              src={successCheck}
              alt=""
              aria-hidden="true"
              className="size-12 lg:size-perf-inset"
            />
            {/* MyPage 수준 통일, 사용자 확정 2026-08-19(7f072f45) — 반응형 확대 제거,
                7f072f45 h1과 동일 위계. */}
            <h1 className="whitespace-nowrap text-center text-[2rem] font-semibold leading-[1.3] tracking-[-0.02em] text-ink">
              결제 요청이 완료 되었어요!
            </h1>
          </div>

          <dl className="w-full max-w-156.5 space-y-1 rounded-perf-modal border border-line px-3 py-5">
            <div className="flex items-center justify-between gap-4 bg-white px-4 py-3">
              <dt className="shrink-0 text-[0.875rem] font-medium text-ink">
                주문번호
              </dt>
              {/* orders.id 형식(order_<timestamp>_<hex>)을 그대로 쓴다 — 시안의
                  '1234567-1234567'은 더미다. 길어서 줄바꿈되도 값을 자르지 않는다. */}
              <dd className="min-w-0 break-all text-right text-[0.875rem] font-medium text-ink">
                {completedOrder.id}
              </dd>
            </div>
            {/* 연결된 학부모, apps/api/_routes/payment/request-enrollment.ts 가 조회한 parentName을
                그대로 표시만 한다(QA F2, 2026-08-27). */}
            <div className="flex items-center justify-between gap-4 bg-white px-4 py-3">
              <dt className="shrink-0 text-[0.875rem] font-medium text-ink">
                연결된 학부모
              </dt>
              <dd className="min-w-0 break-all text-right text-[0.875rem] font-medium text-ink">
                {completedOrder.parentName ?? "—"}
              </dd>
            </div>
            {/* 부가가치세 행 없음(사용자 확정) — orders 스키마엔 부가세 컬럼이
                없고, 시안의 부가세 값도 총액과 동일한 더미였다. */}
            <div className="flex items-center justify-between gap-4 bg-white px-4 py-3">
              <dt className="text-[0.875rem] font-medium text-ink">
                총 결제 금액
              </dt>
              <dd className="text-[0.875rem] font-medium text-ink">
                {formatKRW(completedOrder.amount)}
              </dd>
            </div>
          </dl>

          <div className="flex w-full max-w-100 flex-col items-center">
            <button
              type="button"
              onClick={() => navigate("/mypage?tab=payments")}
              className="flex h-13 w-full items-center justify-center rounded-xl bg-ink-title text-[1rem] font-semibold text-white transition hover:brightness-125"
            >
              마이페이지에서 확인하기
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <>
      <main className="min-h-screen bg-white pt-16">
        <section className="px-5 pb-4 pt-16 text-center sm:px-8">
          <p className="text-[1.125rem] font-medium leading-[1.4] text-ink-sub">
            나에게 맞는 서비스를 선택해주세요
          </p>
          {/* 시안(3921:7066) 원문은 "결제할 서비스를 선택해주세요"이지만 의도적으로
              "결제 요청할"로 바꿨다(사용자 승인, 2026-08-12b) — 이 화면은 결제가
              아니라 결제 "요청"만 만든다(실제 결제는 학부모가 마이페이지에서
              한다). 시안 원문 그대로 두면 학생이 자신이 바로 결제하는 것으로
              오해할 수 있어 정정했다. 시안과 비교하다 되돌리지 말 것.
              MyPage 헤더 위계와 통일하기 위해 반응형 확대를 의도적으로 제거함
              (사용자 확정, 시안 그대로가 아님). */}
          <h1 className="mt-3 text-[2rem] font-semibold leading-[1.3] tracking-[-0.02em] text-[#1e293b]">
            {paysSelf
              ? "결제할 서비스를 선택해 주세요"
              : "결제 요청할 서비스를 선택해주세요"}
          </h1>
        </section>

        <div className="mx-auto w-full max-w-content px-5 pb-40 pt-10 sm:px-8">
          {missingBirthDate && (
            <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-line bg-surface-card px-5 py-4 text-[0.875rem] leading-[1.5] text-ink sm:flex-row sm:items-center sm:justify-between">
              <p className="break-keep">
                생년월일을 입력하면 만 14세 이상은 학부모 연결 없이 바로 결제할
                수 있어요.
              </p>
              <Link
                to="/mypage?tab=profile#birth-date"
                className="inline-flex min-h-13 shrink-0 items-center justify-center rounded-xl border border-line bg-white px-4 font-medium text-ink transition hover:bg-surface-footer"
              >
                생년월일 입력하러 가기
              </Link>
            </div>
          )}

          {selfPurchase.isError && (
            <div className="mb-6 rounded-2xl border border-error/30 bg-white p-6 text-center">
              <p className="text-sm font-bold text-error">
                결제 방법을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.
              </p>
              <button
                type="button"
                onClick={() => void selfPurchase.refetch()}
                className="mt-4 rounded-lg border border-line px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-surface-card"
              >
                다시 시도
              </button>
            </div>
          )}

          {loading && (
            <div className="rounded-2xl border border-line bg-white p-10 text-center text-sm font-bold text-ink-sub">
              요금 정보를 불러오는 중이에요.
            </div>
          )}

          {!loading && hasNoServices && (
            <div className="rounded-2xl border border-error/30 bg-white p-10 text-center">
              <p className="text-sm font-bold text-error">
                요금 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.
              </p>
              <button
                type="button"
                onClick={refetch}
                className="mt-4 rounded-lg border border-line px-5 py-2.5 text-sm font-medium text-ink transition hover:bg-surface-card"
              >
                다시 시도
              </button>
            </div>
          )}

          {!loading && !error && (
            <ServiceCatalog
              services={orgFilteredServices}
              selected={selected}
              onToggle={toggle}
              planNotice={SINGLE_PLAN_NOTICE}
              serviceNotices={SERVICE_NOTICES}
            />
          )}

          {!loading && !error && liveAddons.length > 0 && (
            <AddonSection
              addons={liveAddons}
              quantities={addonQuantities}
              onChange={(productId, quantity) =>
                setAddonQuantities((prev) => ({
                  ...prev,
                  [productId]: quantity,
                }))
              }
            />
          )}
        </div>
      </main>

      {/* 하단 고정 요약 + CTA — 시안 노드 없음(선택 화면 하단 요약은 이 화면
          범위 밖). 기존 구현의 톤(ParentCheckout.jsx 결제 금액 섹션과 동일한
          판매가/할인/총액 dl + 버튼)을 유지한다. */}
      {hasSelection && (
        <div
          data-pay-bar="always"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white shadow-[0_-0.375rem_1.5rem_rgba(13,27,42,0.08)] [@media(max-height:30rem)]:static"
        >
          <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <dl className="flex items-center gap-6 text-[0.875rem] font-medium leading-5 text-ink">
              {productDiscount > 0 && (
                <div>
                  <dt className="text-ink-sub">
                    {PRICE_LABELS.productDiscount}
                  </dt>
                  <dd className="text-primary">
                    -{formatKRW(productDiscount)}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-ink-sub">{PRICE_LABELS.total}</dt>
                <dd className="text-[1.125rem] font-semibold">
                  {formatKRW(saleTotal)}
                </dd>
              </div>
            </dl>
            {selfPurchase.data?.eligible === false && (
              <p className="text-[0.75rem] leading-4 text-ink-sub sm:ml-auto sm:text-right">
                결제 요청을 보내고 연결된 학부모님이 결제를 마쳐야 서비스를
                이용할 수 있어요.
              </p>
            )}
            {selfPurchase.data?.eligible === true && (
              <p className="text-[0.75rem] leading-4 text-ink-sub sm:ml-auto sm:text-right">
                학생 본인 결제가 어려우면 학부모님과 연결해 결제할 수 있어요.
              </p>
            )}
            {selfPurchase.data && (
              <>
                {paysSelf && (
                  <button
                    type="button"
                    onClick={() => void handleSubmit(false)}
                    disabled={!canSubmit}
                    className="w-full shrink-0 rounded-xl border border-line bg-white py-3.5 text-[0.875rem] font-semibold leading-5 text-ink transition hover:bg-surface-card disabled:cursor-not-allowed sm:ml-auto sm:w-auto sm:px-8"
                  >
                    {submitting && !submittingSelf
                      ? "요청하는 중…"
                      : "학부모에게 결제 요청"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSubmit(paysSelf)}
                  disabled={!canSubmit}
                  className={`w-full shrink-0 rounded-xl py-3.5 text-[0.875rem] font-semibold leading-5 transition sm:w-auto sm:px-8 ${
                    canSubmit
                      ? "bg-primary text-white hover:brightness-125"
                      : "cursor-not-allowed border border-line bg-surface-card text-ink"
                  }`}
                >
                  {paysSelf
                    ? submitting && submittingSelf
                      ? "결제 준비 중…"
                      : "결제하기"
                    : submitting
                      ? "요청하는 중…"
                      : "결제 요청"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 화면 2 — 실패 모달(시안 3921:7480) */}
      {showFailModal && (
        <ConfirmModal
          title="결제 요청에 실패했어요."
          onClose={() => setShowFailModal(false)}
        >
          {failModalBody()}
        </ConfirmModal>
      )}

      {/* 서버 제출 실패(학부모 미연결 이외) — 일반 오류/중복 요청(WC043) 공용 모달. */}
      {submitError && (
        <ConfirmModal
          title={submitError.title}
          onClose={() => setSubmitError(null)}
        >
          {submitError.body}
        </ConfirmModal>
      )}
    </>
  );
}
