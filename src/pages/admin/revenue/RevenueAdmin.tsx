import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { addDaysYmd, dayRangeUtc, dayStartUtc, ymdIn } from "#core/time/day.js";
import { formatDateTime } from "#core/time/format.js";
import { browserTimeZone } from "#core/time/zone.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError } from "@/lib/http/client";
import { buildOverview, countOrders } from "@/lib/revenueDashboard";
import { sectionPath } from "@/pages/admin/engine/sectionUrl";
import {
  type RevenueRow,
  revenuePendingQuery,
  revenueRefundsQuery,
  revenueRowsKey,
  revenueRowsQuery,
  revenueSalesAdjustmentsQuery,
  revenueServicesQuery,
} from "@/pages/admin/revenue/api";
import {
  formatMoney,
  formatPaidAt,
  formatServiceName,
} from "@/pages/admin/revenue/format";
import ManualRefundDialog from "@/pages/admin/revenue/ManualRefundDialog";
import PeriodPicker from "@/pages/admin/revenue/PeriodPicker";
import ProcessingRefundDialog from "@/pages/admin/revenue/ProcessingRefundDialog";
import ProductFilter from "@/pages/admin/revenue/ProductFilter";
import {
  approvalLabel,
  paymentMethodLabel,
} from "@/pages/admin/revenue/paymentDisplay";
import { previousPeriod } from "@/pages/admin/revenue/periodRange";
import RefundAmountDialog from "@/pages/admin/revenue/RefundAmountDialog";
import RevenueDashboard from "@/pages/admin/revenue/RevenueDashboard";
import RevenueDetailFilters, {
  type PaidRange,
} from "@/pages/admin/revenue/RevenueDetailFilters";
import { refundKeys } from "@/pages/admin/revenue/refundApi";
import { revenueExportRow } from "@/pages/admin/revenue/revenueExport";
import SalesDetailDialog from "@/pages/admin/revenue/SalesDetailDialog";
import { settlementBadgeQuery } from "@/pages/admin/settlement/api";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { toastSuccess, toastWarning } from "@/pages/admin/shared/adminToast";
import { downloadCsv } from "@/pages/admin/shared/csvExport";
import { formatAmount } from "@/pages/admin/shared/formatAmount";
import { useSensitiveActionGate } from "@/pages/admin/shared/SensitiveActionGate";
import { useCanEditMenu } from "@/pages/admin/shared/sectionEditAccess";
import { AdminCardsSkeleton } from "@/pages/admin/shared/skeletons/AdminCardsSkeleton";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

// 줄의 매출조정, 매출취소 버튼. 둘 다 같은 화면에서 그 주문을 찾아 시작한다.
const SALES_ADJUST_ACTIONS = ["매출조정", "매출취소"] as const;

// ---------------------------------------------------------------------------
// 매출 및 결제(revenue), Figma 4466:7097.
//
// 무엇이 달라졌나
//   예전 「매출 조정」, 「매출 정산」, 「일일정산」은 운영자가 손으로 적는 수기
//   장부였고 실제 결제와 연결이 없었다(2026-08-23 에 셋 다 없앴다). 이 화면은
//   **실제 결제**(orders/order_items)를 본다, admin_revenue_items 뷰가 원천이고,
//   주문 단위 할인 안분과 환불 차감을 거기서 이미 끝내 놓았다.
//   그래서 이 파일은 "기간을 자르고 합을 낸다"만 한다.
//
// 매출 정의 (사용자 확정 2026-08-23)
//   매출 = 정상 건의 최종 결제 금액 합 − 환불된 금액 합.
//   뷰의 net_amount 가 이미 그 차감을 마친 값이라 **net_amount 를 더하면 끝난다.**
//   ⚠️ 환불은 "승인"이 아니라 **실제 환불 완료**(refund_requests.status='completed')
//     기준이다. 승인 기준으로 빼면 토스 취소가 실패했을 때 돈은 안 나갔는데
//     매출만 줄어든다(뷰 상단 주석 참고).
// ---------------------------------------------------------------------------

const HEAD = "whitespace-normal px-3 py-3 font-semibold";

// 상태 말에서 Badge 모양으로 가는 표(P6). 표에 없는 값은 outline 이다.
const STATUS_BADGE: Record<
  string,
  { variant: "outline" | "destructive"; className?: string }
> = {
  환불완료: { variant: "outline", className: "bg-surface-success" },
  처리중: { variant: "outline", className: "bg-surface-warning" },
  현금처리중: { variant: "outline", className: "bg-surface-warning" },
  환불대기: { variant: "destructive" },
  매출취소: { variant: "destructive" },
};
const OUTLINE = { variant: "outline" } as const;

// QA 271 내보내기 컬럼, 화면 표의 여덟 칸에 결제자 이메일을 더한 것이다.
// 이메일은 표에 결제자명이 없을 때만 대체 표기로 쓰여 눈에 잘 띄지 않지만,
// 파일에는 있어야 정산 대사(對査)에 쓸 수 있다. 이 이메일 때문에 이 다운로드가
// 개인정보 반출이고, 그래서 게이트를 탄다.
const REVENUE_EXPORT_COLUMNS = [
  { key: "paid_at", label: "결제일시", type: "datetime" },
  { key: "payer_name", label: "결제자" },
  { key: "payer_phone_masked", label: "연락처" },
  { key: "payer_email", label: "결제자 이메일" },
  { key: "item_name", label: "이용 서비스" },
  { key: "student_name", label: "이용 학생" },
  { key: "list_amount", label: "서비스 금액", type: "money" },
  { key: "discount_amount", label: "할인 금액", type: "money" },
  { key: "paid_amount", label: "최종 결제 금액", type: "money" },
  { key: "refunded_amount", label: "환불 금액", type: "money" },
  { key: "net_amount", label: "순매출", type: "money" },
  { key: "payment_method_label", label: "결제수단" },
  { key: "approval_label", label: "승인번호" },
  { key: "status_label", label: "상태" },
];

// 상세 상태 탭(REV-01#12). 결제대기는 입금 전 가상계좌 주문이고 상세에만 나온다. 카드, 차트, 비중, 집계, 전체 요약에는 세지 않는다(REV-01#12.9).
const PENDING_WORD = "결제대기";
const STATUS_TABS = [PENDING_WORD, "결제완료", "환불대기", "환불완료"] as const;
const STATUS_TAB =
  "h-auto flex-none px-4 py-2 font-medium group-data-horizontal/tabs:after:bottom-0 data-active:text-primary data-active:after:bg-primary";

// 결제일 기간(REV-01#15)은 보는 사람의 시간대 하루로 자른다. 결제 일시가 빈 결제대기 줄은 주문을 만든 시각(listed_at)으로 자른다.
function isPaidWithin(
  listedAt: string,
  { paidFrom, paidTo }: PaidRange,
  timeZone: string,
): boolean {
  if (!paidFrom && !paidTo) return true;
  const at = Date.parse(listedAt);
  return (
    (!paidFrom || at >= Date.parse(dayStartUtc(paidFrom, timeZone))) &&
    (!paidTo || at < Date.parse(dayStartUtc(addDaysYmd(paidTo, 1), timeZone)))
  );
}

// "상품별" 드롭다운에 걸리는 줄. 빈 문자열은 전체다.
function ofService(
  { service_key }: { service_key: string | null },
  service: string,
): boolean {
  return service === "" || service_key === service;
}

export default function RevenueAdmin() {
  // 화면의 "오늘"과 기간은 보는 사람의 브라우저 시간대 기준이다.
  const timeZone = useMemo(() => browserTimeZone(), []);
  const todayYmd = useMemo(() => ymdIn(new Date(), timeZone), [timeZone]);
  const monthStartYmd = `${todayYmd.slice(0, 7)}-01`;
  const yearStartYmd = `${todayYmd.slice(0, 4)}-01-01`;

  const [searchParams, setSearchParams] = useSearchParams();
  // 새로고침해도 탭과 기간이 남도록 URL 이 정본이다. 없으면 이번 달 1일~오늘.
  const periodFrom = searchParams.get("from") ?? monthStartYmd;
  const periodTo = searchParams.get("to") ?? todayYmd;
  const activeStatus = searchParams.get("status") ?? "all";
  // 입력칸 값은 상태로 쥔다. 데이터 라우터의 주소 갱신은 전환(transition)이라
  // 주소를 그대로 value 로 쓰면 한글 조합이 끊긴다.
  const [keyword, setKeyword] = useState(searchParams.get("q") ?? "");
  const paidFrom = searchParams.get("paidFrom") ?? "";
  const paidTo = searchParams.get("paidTo") ?? "";
  const settlement = searchParams.get("settlement") ?? "";

  // "상품별" 드롭다운(REV-01#3). 빈 문자열은 전체다. 화면 전체를 거른다(#3.5).
  const service = searchParams.get("service") ?? "";

  // 올해 1월 1일~오늘. 전체 요약(REV-01#4)의 주간, 월간, 연간 금액을 이 한 번의 조회로
  // 다 계산한다(올해가 나머지 둘을 포함한다). 기간 선택과 상관없이 같다.
  // 상한은 '미만'으로 비교한다, 다음 날 0시 직전의 1초도 새지 않는다.
  const yearRange = dayRangeUtc(yearStartYmd, todayYmd, timeZone);
  const yearQuery = useQuery(
    revenueRowsQuery(yearRange.from, yearRange.toExclusive),
  );
  // 전체 요약의 환불은 매출과 같은 올해 범위에서 환불 처리 대장에 올라간 날로 센다(REV-01#6.8).
  const yearRefundsQuery = useQuery(
    revenueRefundsQuery(yearRange.from, yearRange.toExclusive),
  );
  // 달력으로 고른 기간. 대시보드와 표가 같이 쓴다.
  const periodRange = dayRangeUtc(periodFrom, periodTo, timeZone);
  const periodQuery = useQuery(
    revenueRowsQuery(periodRange.from, periodRange.toExclusive),
  );

  const refundsQuery = useQuery(
    revenueRefundsQuery(periodRange.from, periodRange.toExclusive),
  );
  // 기간별 요약 카드의 전기 대비 증감. 화면을 막지 않고, 못 받으면 증감만 빠진다.
  const before = previousPeriod(periodFrom, periodTo);
  const previousRange = dayRangeUtc(before.from, before.to, timeZone);
  const previousQuery = useQuery(
    revenueRowsQuery(previousRange.from, previousRange.toExclusive),
  );
  const previousRefundsQuery = useQuery(
    revenueRefundsQuery(previousRange.from, previousRange.toExclusive),
  );
  // 항목별 집계 요약의 매출조정, 매출취소 두 줄. 실패하면 두 줄만 빠지고 화면은 그대로 둔다.
  const salesAdjustQuery = useQuery(
    revenueSalesAdjustmentsQuery(periodRange.from, periodRange.toExclusive),
  );
  // QA 274 「처리 필요 항목」, 환불 원장에서 대기 건수만 센다. 목록을 통째로
  // 받지 않고 count 만 받는다(화면이 쓰는 건 숫자뿐이고, 환불 신청에는
  // 계좌, 사유 같은 개인정보가 들어 있어 필요 없는 걸 끌어오지 않는다).
  const pendingQuery = useQuery(revenuePendingQuery);
  const servicesQuery = useQuery(revenueServicesQuery);
  // REV-01#8 "일일정산 미마감 건". 메뉴 배지와 같은 쿼리라 마감하면 함께 다시 읽는다. 일일 정산 권한이 없으면(403) 그 줄을 빼고 그린다.
  const settlementBadge = useQuery(settlementBadgeQuery);

  // 처음 받을 때와 기간 키가 바뀔 때만 스켈레톤이다. 배경 재조회는 행을 그대로 둔다.
  const loading =
    yearQuery.isPending ||
    yearRefundsQuery.isPending ||
    periodQuery.isPending ||
    refundsQuery.isPending;
  const queryClient = useQueryClient();
  const loadError =
    yearQuery.error ??
    yearRefundsQuery.error ??
    periodQuery.error ??
    refundsQuery.error;
  const error = loadError
    ? loadError instanceof ApiError
      ? loadError.detail
      : loadError.message
    : "";
  // 실패하면 이전 값 대신 빈 목록을 보인다(조회 실패 때 옛 매출이 남지 않도록).
  const yearRows = useMemo<RevenueRow[]>(
    () => (yearQuery.error ? [] : (yearQuery.data ?? [])),
    [yearQuery.data, yearQuery.error],
  );
  const periodRows = useMemo<RevenueRow[]>(
    () => (periodQuery.error ? [] : (periodQuery.data ?? [])),
    [periodQuery.data, periodQuery.error],
  );

  const presentKeys = useMemo(
    () =>
      new Set(
        [...yearRows, ...periodRows]
          .filter((row) => row.status_word !== PENDING_WORD)
          .map((row) => row.service_key),
      ),
    [yearRows, periodRows],
  );
  const yearProductRows = useMemo(
    () => yearRows.filter((row) => ofService(row, service)),
    [yearRows, service],
  );
  const periodProductRows = useMemo(
    () => periodRows.filter((row) => ofService(row, service)),
    [periodRows, service],
  );

  // 결제대기 줄은 상세 표와 상태 탭에만 둔다. 카드, 차트, 비중, 집계, 전체 요약은 이 두 목록으로 센다(REV-01#12.9).
  const yearSalesRows = useMemo(
    () => yearProductRows.filter((row) => row.status_word !== PENDING_WORD),
    [yearProductRows],
  );
  const periodSalesRows = useMemo(
    () => periodProductRows.filter((row) => row.status_word !== PENDING_WORD),
    [periodProductRows],
  );

  // 대시보드 보조 지표라 실패해도 화면 전체를 막지 않는다, 0으로 두고 넘어간다.
  const pending = pendingQuery.data ?? {
    approvalWaiting: 0,
    processWaiting: 0,
  };

  useEffect(() => {
    if (pendingQuery.error)
      console.error("환불 대기 건수 조회 실패:", pendingQuery.error);
  }, [pendingQuery.error]);

  useEffect(() => {
    if (loadError) console.error("매출 조회 실패:", loadError);
  }, [loadError]);

  const previousError = previousQuery.error ?? previousRefundsQuery.error;
  useEffect(() => {
    if (previousError) console.error("전기 매출 조회 실패:", previousError);
  }, [previousError]);

  // REV-01#17 수동처리. 환불 신청 메뉴의 수정 권한이 있을 때만 버튼이 보이고, 서버도 같은 권한으로 막는다.
  const canProcessRefund = useCanEditMenu("refundRequests");
  // REV-01#16.1 매출조정, 매출취소 버튼. 두 버튼은 매출조정/매출취소 화면으로 가므로 그 화면의 수정 권한이 있을 때만 보인다.
  const canAdjustSales = useCanEditMenu("salesAdjust");
  const navigate = useNavigate();
  const [manualOrderId, setManualOrderId] = useState<string | null>(null);
  const [detailRow, setDetailRow] = useState<RevenueRow | null>(null);
  // 처리 중 수동처리 줄의 창 키. 다시 시도와 실패로 닫기 창을 연다.
  const [processingWindowKey, setProcessingWindowKey] = useState<string | null>(
    null,
  );
  // REV-01#17 환불대기 줄의 승인하기. 학부모 승인이 끝난 열린 신청의 환불 금액 계산 창을 연다.
  const [approveRequestId, setApproveRequestId] = useState<number | null>(null);

  // 개인정보 반출 게이트 (QA 271).
  const { requestAccess, gate } = useSensitiveActionGate();

  // 기간 선택 팝업의 확인. 같은 기간이어도 옛 행 대신 스켈레톤 뒤 새 행을 보인다.
  function applyPeriod(fromYmd: string, toYmd: string) {
    const beforeNext = previousPeriod(fromYmd, toYmd);
    for (const { from, to } of [{ from: fromYmd, to: toYmd }, beforeNext]) {
      const range = dayRangeUtc(from, to, timeZone);
      void queryClient.resetQueries({
        queryKey: revenueRowsQuery(range.from, range.toExclusive).queryKey,
      });
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("from", fromYmd);
        next.set("to", toYmd);
        return next;
      },
      { replace: true },
    );
  }

  function selectStatus(status: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (status === "all") next.delete("status");
        else next.set("status", status);
        return next;
      },
      { replace: true },
    );
  }

  function setFilterParams(patch: Record<string, string>) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  }

  function refresh() {
    void queryClient.resetQueries({ queryKey: revenueRowsKey });
  }

  function refreshAfterManualRefund() {
    refresh();
    void queryClient.invalidateQueries({ queryKey: refundKeys.all });
  }

  // 상세 표와 내려받기는 고른 상태 탭의 줄만 본다(REV-01#12, #18). 탭 괄호 안은 선택 기간 줄의 건수다.
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const counted = new Set<string>();
    for (const row of periodProductRows) {
      if (row.status_word === null || counted.has(row.order_id)) continue;
      counted.add(row.order_id);
      counts[row.status_word] = (counts[row.status_word] ?? 0) + 1;
    }
    return counts;
  }, [periodProductRows]);
  const detailRows = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return periodProductRows.filter(
      (row) =>
        (activeStatus === "all" || row.status_word === activeStatus) &&
        (settlement === "" || row.settlement_status === settlement) &&
        isPaidWithin(row.listed_at, { paidFrom, paidTo }, timeZone) &&
        (term === "" ||
          [row.student_name, row.order_id, row.approve_no, row.item_name].some(
            (value) => value?.toLowerCase().includes(term),
          )),
    );
  }, [
    periodProductRows,
    activeStatus,
    settlement,
    keyword,
    paidFrom,
    paidTo,
    timeZone,
  ]);

  // 환불 대장을 못 읽으면 환불 0원 카드를 지어내지 않고 기간별 대시보드를 그리지 않는다.
  const filteredRefunds = useMemo(
    () =>
      refundsQuery.error
        ? undefined
        : refundsQuery.data?.filter((refund) => ofService(refund, service)),
    [refundsQuery.data, refundsQuery.error, service],
  );

  // 전기도 결제대기를 빼고 같은 상품으로 거른다. 하나라도 못 받았으면 0으로 지어내지 않고 비운다.
  const previous = useMemo(() => {
    const rows = previousQuery.data;
    const refunds = previousRefundsQuery.data;
    if (previousError || !rows || !refunds) return undefined;
    return {
      rows: rows.filter(
        (row) => ofService(row, service) && row.status_word !== PENDING_WORD,
      ),
      refunds: refunds.filter((refund) => ofService(refund, service)),
    };
  }, [previousQuery.data, previousRefundsQuery.data, previousError, service]);

  const yearRefunds = useMemo(
    () =>
      yearRefundsQuery.error
        ? []
        : (yearRefundsQuery.data ?? []).filter((refund) =>
            ofService(refund, service),
          ),
    [yearRefundsQuery.data, yearRefundsQuery.error, service],
  );
  const overview = useMemo(
    () => buildOverview(yearSalesRows, yearRefunds, todayYmd, timeZone),
    [yearSalesRows, yearRefunds, todayYmd, timeZone],
  );

  const salesAdjust = useMemo(() => {
    const data = salesAdjustQuery.data;
    return (
      data && {
        adjustments: data.adjustments.filter((e) => ofService(e, service)),
        cancellations: data.cancellations.filter((e) => ofService(e, service)),
      }
    );
  }, [salesAdjustQuery.data, service]);

  // QA 271, 매출, 결제 다운로드. 결제자 이름, 이메일, 가린 연락처가 함께 나가므로 게이트를 탄다.
  function exportRevenue() {
    downloadCsv(
      `매출및결제_${periodFrom}_${periodTo}.csv`,
      detailRows.map(revenueExportRow),
      REVENUE_EXPORT_COLUMNS,
    );
    toastSuccess(
      "CSV 파일이 다운로드되었습니다. (Excel에서 바로 열 수 있습니다)",
    );
  }

  function requestExport() {
    if (detailRows.length === 0) {
      toastWarning("내보낼 표 데이터가 없습니다.");
      return;
    }

    requestAccess({
      action: "download",
      resourceKey: "revenue",
      title: "매출 및 결제 다운로드",
      description: `${periodFrom} ~ ${periodTo} 결제 ${detailRows.length.toLocaleString()}건(결제자 이름, 이메일, 가린 연락처 포함)이 CSV 파일로 저장됩니다.`,
      rowCount: detailRows.length,
      onGranted: exportRevenue,
    });
  }

  return (
    <div>
      {gate}
      {detailRow !== null && (
        <SalesDetailDialog
          row={detailRow}
          timeZone={timeZone}
          onClose={() => setDetailRow(null)}
        />
      )}
      {manualOrderId !== null && (
        <ManualRefundDialog
          orderId={manualOrderId}
          onClose={() => setManualOrderId(null)}
          onChanged={refreshAfterManualRefund}
        />
      )}

      {processingWindowKey !== null && (
        <ProcessingRefundDialog
          windowKey={processingWindowKey}
          onClose={() => setProcessingWindowKey(null)}
          onChanged={refreshAfterManualRefund}
        />
      )}

      {approveRequestId !== null && (
        <RefundAmountDialog
          refundRequestId={approveRequestId}
          onClose={() => setApproveRequestId(null)}
          onChanged={refreshAfterManualRefund}
        />
      )}

      <AdminPageHeader
        title="매출/환불 관리"
        description="기간을 선택하면 매출, 할인, 환불, 순매출 현황이 함께 갱신됩니다."
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {servicesQuery.error && (
              <p role="alert" className="text-sm text-destructive">
                상품 목록을 불러오지 못했습니다.
              </p>
            )}
            <ProductFilter
              services={servicesQuery.data ?? []}
              presentKeys={presentKeys}
              value={service}
              onChange={(next) => setFilterParams({ service: next })}
            />
          </div>
        }
      />

      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <section aria-labelledby="revenue-overview" className="mb-5">
          <h2 id="revenue-overview" className="mb-3 text-base font-semibold">
            전체 요약
          </h2>
          {loading ? (
            <AdminCardsSkeleton
              count={3}
              label="매출 요약을 불러오는 중입니다."
            />
          ) : (
            <div className="grid gap-3 lg:grid-cols-3">
              {overview.map((card) => (
                <Card key={card.key} size="sm" className="bg-muted px-2">
                  <h3 className="text-sm font-medium text-muted-foreground">
                    {card.label}
                  </h3>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    {(
                      [
                        ["주간", card.week],
                        ["월간", card.month],
                        ["연간", card.year],
                      ] as const
                    ).map(([term, value]) => (
                      <div key={term} className="contents">
                        <dt className="text-sm text-muted-foreground">
                          {term}
                        </dt>
                        <dd className="text-right text-lg font-semibold tabular-nums">
                          {formatMoney(value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>

      <section aria-labelledby="revenue-period" className="mb-6">
        <div className="mb-6 bg-white px-6 py-5 shadow-sm">
          <h2 id="revenue-period" className="mb-3 text-base font-semibold">
            기간별 요약
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">
              기간
            </span>
            <PeriodPicker
              from={periodFrom}
              to={periodTo}
              todayYmd={todayYmd}
              onConfirm={applyPeriod}
            />
            <Button type="button" variant="outline" size="lg" onClick={refresh}>
              <RefreshCw aria-hidden="true" />
              새로고침
            </Button>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-3 text-sm font-medium text-destructive"
            >
              조회에 실패했습니다: {error}
            </p>
          )}
        </div>

        {/* QA 274 총괄 대시보드, 파일18 「정산관리」의 정산 총괄표. 선택 기간의 행(periodRows)을 그대로 본다. */}
        {!loading && filteredRefunds && (
          <RevenueDashboard
            rows={periodSalesRows}
            refunds={filteredRefunds}
            previous={previous}
            salesAdjust={salesAdjust}
            pending={pending}
            openSettlementDays={settlementBadge.data}
            timeZone={timeZone}
            periodFrom={periodFrom}
            periodTo={periodTo}
            todayYmd={todayYmd}
          />
        )}
      </section>

      <section
        aria-labelledby="revenue-detail"
        className="space-y-4 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="revenue-detail" className="text-base font-semibold">
            상세
          </h2>
          <Button
            type="button"
            size="lg"
            className="bg-foreground text-background hover:bg-foreground/80"
            onClick={requestExport}
          >
            엑셀 다운로드
          </Button>
        </div>
        <RevenueDetailFilters
          keyword={keyword}
          onKeywordChange={(q) => {
            setKeyword(q);
            setFilterParams({ q });
          }}
          settlement={settlement}
          onSettlementChange={(next) => setFilterParams({ settlement: next })}
          paidRange={{ paidFrom, paidTo }}
          onSearch={({ paidFrom, paidTo }) =>
            setFilterParams({ paidFrom, paidTo })
          }
          onReset={() => {
            setKeyword("");
            setFilterParams({
              q: "",
              settlement: "",
              paidFrom: "",
              paidTo: "",
            });
            refresh();
          }}
        />
        <Tabs value={activeStatus} onValueChange={selectStatus}>
          <TabsList
            variant="line"
            aria-label="상태"
            className="group-data-horizontal/tabs:h-auto w-full flex-wrap justify-start border-b border-border bg-white"
          >
            <TabsTrigger value="all" className={STATUS_TAB}>
              전체({countOrders(periodProductRows)})
            </TabsTrigger>
            {STATUS_TABS.map((label) => (
              <TabsTrigger key={label} value={label} className={STATUS_TAB}>
                {label}({statusCounts[label] ?? 0})
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {loading ? (
          <AdminTableSkeleton
            columns={12}
            label="매출 및 결제 목록을 불러오는 중입니다."
          />
        ) : (
          <div>
            <AdminTableFrame
              label="매출 및 결제 목록"
              className="min-w-[62.5rem]"
            >
              <TableHeader>
                <TableRow className="text-left hover:bg-transparent">
                  <TableHead scope="col" className={HEAD}>
                    결제 일시
                  </TableHead>
                  <TableHead scope="col" className={HEAD}>
                    결제자
                  </TableHead>
                  <TableHead scope="col" className={HEAD}>
                    연락처
                  </TableHead>
                  <TableHead scope="col" className={HEAD}>
                    이용 서비스
                  </TableHead>
                  <TableHead scope="col" className={HEAD}>
                    이용 학생
                  </TableHead>
                  <TableHead
                    scope="col"
                    className={`${HEAD} text-right tabular-nums`}
                  >
                    정상가(원)
                  </TableHead>
                  <TableHead
                    scope="col"
                    className={`${HEAD} text-right tabular-nums`}
                  >
                    할인가(원)
                  </TableHead>
                  <TableHead
                    scope="col"
                    className={`${HEAD} text-right tabular-nums`}
                  >
                    판매가(원)
                  </TableHead>
                  <TableHead scope="col" className={HEAD}>
                    결제수단
                  </TableHead>
                  <TableHead scope="col" className={HEAD}>
                    승인번호
                  </TableHead>
                  <TableHead scope="col" className={`${HEAD} w-24`}>
                    상태
                  </TableHead>
                  <TableHead
                    scope="col"
                    className={`${HEAD} lg:sticky lg:right-0 lg:border-l lg:bg-white`}
                  >
                    환불처리
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detailRows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={12}
                      className="whitespace-normal px-3 py-12 text-center text-muted-foreground"
                    >
                      조건에 맞는 매출 내역이 없습니다.
                    </TableCell>
                  </TableRow>
                ) : (
                  detailRows.map((row) => (
                    <TableRow key={row.order_item_id}>
                      <TableCell className="px-3 py-3">
                        {row.paid_at
                          ? formatPaidAt(row.paid_at, timeZone)
                          : "-"}
                      </TableCell>
                      <TableCell className="whitespace-normal px-3 py-3 font-medium">
                        {row.payer_name || row.payer_email || "-"}
                      </TableCell>
                      <TableCell className="px-3 py-3 tabular-nums">
                        {row.payer_phone_masked ?? "-"}
                      </TableCell>
                      <TableCell className="whitespace-normal px-3 py-3">
                        {formatServiceName(row.item_name)}
                      </TableCell>
                      <TableCell className="whitespace-normal px-3 py-3">
                        {row.student_name || "-"}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right tabular-nums">
                        {formatAmount(Number(row.list_amount || 0))}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right tabular-nums">
                        {formatAmount(Number(row.discount_amount || 0))}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right font-medium tabular-nums">
                        {formatAmount(Number(row.paid_amount || 0))}
                        {row.adjusted && (
                          <div className="text-xs font-normal text-muted-foreground">
                            조정 반영
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-normal px-3 py-3">
                        {paymentMethodLabel(row)}
                      </TableCell>
                      <TableCell className="px-3 py-3 tabular-nums">
                        {approvalLabel(row)}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        {row.status_word !== null && (
                          <>
                            <Badge
                              {...(STATUS_BADGE[row.status_word] ?? OUTLINE)}
                            >
                              {row.status_word}
                            </Badge>
                            {row.status_partial && (
                              <span className="ml-1 text-xs text-destructive">
                                일부 환불
                              </span>
                            )}
                          </>
                        )}
                      </TableCell>
                      <TableCell className="px-3 py-3 lg:sticky lg:right-0 lg:border-l lg:bg-white">
                        {row.status_word !== PENDING_WORD && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="mr-2"
                            onClick={() => setDetailRow(row)}
                          >
                            상세
                          </Button>
                        )}
                        {canAdjustSales &&
                          row.status_word !== "매출취소" &&
                          row.status_word !== PENDING_WORD &&
                          SALES_ADJUST_ACTIONS.map((label) => (
                            <Button
                              key={label}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="mr-2"
                              onClick={() =>
                                navigate({
                                  pathname: sectionPath("salesAdjust"),
                                  search: `?q=${encodeURIComponent(row.order_id)}`,
                                })
                              }
                            >
                              {label}
                            </Button>
                          ))}
                        {canProcessRefund &&
                          row.open_refund_request_id !== null && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setApproveRequestId(row.open_refund_request_id)
                              }
                            >
                              승인하기
                            </Button>
                          )}
                        {row.has_processing_manual_refund &&
                          (canProcessRefund &&
                          row.processing_manual_refund_window_key !== null ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setProcessingWindowKey(
                                  row.processing_manual_refund_window_key,
                                )
                              }
                            >
                              처리 중
                            </Button>
                          ) : (
                            <span className="text-sm text-ink-sub">
                              처리 중
                            </span>
                          ))}
                        {canProcessRefund && row.manual_refund_available && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setManualOrderId(row.order_id)}
                          >
                            수동처리
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </AdminTableFrame>
          </div>
        )}
      </section>
    </div>
  );
}
