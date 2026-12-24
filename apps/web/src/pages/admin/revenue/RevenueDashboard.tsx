import type { RevenueRefund } from "@winning/shared/revenue/refunds.js";
import type { RevenueSalesAdjustments } from "@winning/shared/revenue/sales-adjustments.js";
import { Download, Printer } from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  buildDailyTrend,
  buildProgramShare,
  buildRevenueKpis,
  buildSummaryRows,
  type RevenuePeriodData,
  type RevenueRowLike,
} from "@/lib/revenueDashboard";
import { sectionPath } from "@/pages/admin/engine/sectionUrl";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { downloadCsv } from "@/pages/admin/shared/csvExport";
import { formatAmount } from "@/pages/admin/shared/formatAmount";

interface RevenuePending {
  /** 환불 신청 중 아직 승인/반려가 안 난 건. */
  approvalWaiting: number;
  /** 승인은 났고 실제 환불 처리가 안 끝난 건. */
  processWaiting: number;
}

interface Props {
  rows: RevenueRowLike[];
  /** 기간 안에 환불 처리 대장에 올라간 줄. */
  refunds: RevenueRefund[];
  /** 전기의 줄과 환불. 받지 못했으면 undefined 이고 카드에 증감을 그리지 않는다. */
  previous?: RevenuePeriodData | undefined;
  /** 기간 안의 매출조정 장부와 매출취소 명단. 읽지 못했으면 undefined 이고 그 두 줄을 그리지 않는다. */
  salesAdjust?: RevenueSalesAdjustments | undefined;
  pending: RevenuePending;
  /** 일일정산 미마감 건(REV-01#8, 메뉴 배지와 같은 수). 일일 정산 권한이 없거나 조회에 실패하면 undefined 이고 그 줄을 그리지 않는다. */
  openSettlementDays?: number | undefined;
  /** 일별 추이를 자를 시간대. 화면과 같은 값을 써야 한다. */
  timeZone: string;
  /** 기준 기간(달력 날짜). 인쇄물 머리와 파일 이름에 쓴다. */
  periodFrom: string;
  periodTo: string;
  /** 출력일. 보는 사람의 브라우저 시간대로 정한 오늘이다. */
  todayYmd: string;
}

// ---------------------------------------------------------------------------
// 매출 총괄 대시보드 (QA 274) — 파일18 「위닝에듀 정산관리」의 정산 총괄표.
//
// 원본 화면은 KPI 5칸 · 일별 추이 · 처리 필요 항목 · 프로그램별 비중 · 항목별
// 집계 요약 다섯 블록이다. 그중 **원장이 있는 것만** 그린다:
//   - 매출조정 / 매출취소 : 집계 요약의 두 줄은 매출조정 장부와 매출취소 명단에서
//     센다(REV-01#10.2). 읽지 못하면 두 줄을 뺀다. 처리 필요 항목의 "검토중"은
//     결재가 없어(REV-05#4) 늘 0건이다.
//   - 일일정산 미마감 : 일일 정산 마감(settlement_closings)의 미마감 일자 수를 부모가 넘긴다(REV-01#8).
// 없는 숫자를 0으로 지어내면 "처리할 게 없다"로 읽혀 더 나쁘다 — 행 자체를 뺀다.
//
// 계산은 전부 lib/revenueDashboard 에 있다. 여기는 그리기만 한다.
// ---------------------------------------------------------------------------

const TONE_COLOR: Record<string, string> = {
  primary: "#2348ff",
  warning: "#b88737",
  info: "#0f7b8a",
  danger: "#e5484d",
  success: "#2f8f4e",
};

// 항목별 집계 요약 내보내기 칸(REV-01#10). 화면 표와 같은 세 칸이다.
const SUMMARY_EXPORT_COLUMNS = [
  { key: "label", label: "항목" },
  { key: "count", label: "건수" },
  { key: "amount", label: "금액" },
];

function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}

export default function RevenueDashboard({
  rows,
  refunds,
  previous,
  salesAdjust,
  pending,
  openSettlementDays,
  timeZone,
  periodFrom,
  periodTo,
  todayYmd,
}: Props) {
  const navigate = useNavigate();
  const periodLabel = `${periodFrom} ~ ${periodTo}`;
  const kpis = useMemo(
    () => buildRevenueKpis(rows, refunds, previous),
    [rows, refunds, previous],
  );
  const trend = useMemo(
    () => buildDailyTrend(rows, refunds, timeZone),
    [rows, refunds, timeZone],
  );
  const share = useMemo(() => buildProgramShare(rows), [rows]);
  const summary = useMemo(
    () => buildSummaryRows(rows, refunds, salesAdjust),
    [rows, refunds, salesAdjust],
  );

  // 막대 높이의 기준. 0으로 나누지 않도록 최소 1을 깐다.
  const trendMax = Math.max(
    1,
    ...trend.map((point) => Math.max(point.paid, point.refund)),
  );

  // 환불 두 줄은 환불 신청 내역으로 간다. 승인과 현금처리중 건의 "환불처리" 버튼이 그 목록에 있다(REV-02#6).
  const todos = [
    ...(openSettlementDays === undefined
      ? []
      : [
          {
            title: "일일정산 미마감 건",
            count: openSettlementDays,
            section: "dailySettlement",
          },
        ]),
    {
      title: "환불 승인/검토 대기",
      count: pending.approvalWaiting,
      section: "refundRequests",
    },
    {
      title: "환불처리 대기 (승인/현금)",
      count: pending.processWaiting,
      section: "refundRequests",
    },
    // 결재를 두지 않아(REV-05#4) 조정 등록 명단과 매출 취소 명단에 "검토중"이 없다. 늘 0건이다(REV-01#8.2).
    {
      title: "매출조정/매출취소 검토중",
      count: 0,
      section: "salesAdjust",
    },
  ];

  // 개인정보가 없는 합계 표라 개인정보 반출 게이트를 타지 않는다.
  function exportSummary() {
    downloadCsv(
      `항목별집계요약_${periodFrom}_${periodTo}.csv`,
      summary.map((entry) => ({ ...entry })),
      SUMMARY_EXPORT_COLUMNS,
    );
  }

  return (
    // 정산 총괄표(REV-01#11). 인쇄할 때는 이 영역만 A4 한 장으로 찍는다(apps/web/src/index.css).
    <div data-print-root className="mb-6 space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        <p className="text-xs font-medium text-muted-foreground">
          인쇄 대화상자에서 "PDF로 저장"을 선택하면 정산 총괄표가 1페이지 PDF로
          저장됩니다.
        </p>
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => window.print()}
        >
          <Printer aria-hidden="true" />
          PDF 다운로드
        </Button>
      </div>

      <div className="hidden print:block">
        <p className="text-lg font-semibold">위닝에듀 정산 총괄표</p>
        <p className="text-sm">기준 기간 {periodLabel}</p>
        <p className="text-sm">출력일 {todayYmd}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => (
          <Card
            key={kpi.key}
            size="sm"
            className="border-l-4 px-2"
            style={{ borderLeftColor: TONE_COLOR[kpi.tone] }}
          >
            <div className="text-xs font-medium text-muted-foreground">
              {kpi.label}
            </div>
            <div className="text-xl font-semibold tabular-nums">
              {formatMoney(kpi.value)}
            </div>
            {kpi.change && (
              <div className="text-xs font-medium text-muted-foreground tabular-nums print:hidden">
                {kpi.change}
              </div>
            )}
            <div className="text-xs font-medium text-muted-foreground">
              {kpi.sub}
            </div>
          </Card>
        ))}
      </div>

      <div className="grid items-stretch gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="bg-white p-6 shadow-sm">
          <h3 className="text-sm font-semibold">
            일별 매출 · 환불 추이
            <span className="ml-2 text-xs font-medium text-muted-foreground">
              {periodLabel}
            </span>
          </h3>

          {trend.length === 0 ? (
            <p className="mt-6 text-sm font-medium text-muted-foreground">
              표시할 데이터가 없습니다.
            </p>
          ) : (
            <>
              <ScrollArea axis="x" className="mt-4 h-40">
                <div className="flex h-40 items-end gap-1">
                  {trend.map((point) => (
                    <div
                      key={point.ymd}
                      className="flex min-w-8 flex-1 flex-col items-center gap-1"
                      title={`${point.ymd} · 실납부 ${formatMoney(point.paid)} · 환불 ${formatMoney(point.refund)}`}
                    >
                      <div className="flex h-32 w-full items-end justify-center gap-0.5">
                        <div
                          className="w-3 bg-primary"
                          style={{
                            height: `${(point.paid / trendMax) * 100}%`,
                          }}
                        />
                        <div
                          className="w-3 bg-[#e5484d]"
                          style={{
                            height: `${(point.refund / trendMax) * 100}%`,
                          }}
                        />
                      </div>
                      <div className="text-xs font-medium text-muted-foreground">
                        {point.ymd.slice(5).replace("-", "/")}
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>

              <div className="mt-3 flex gap-4 text-xs font-medium text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 bg-primary" /> 매출(원)
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 bg-[#e5484d]" />{" "}
                  환불(원)
                </span>
              </div>
            </>
          )}
        </div>

        <div className="bg-white p-6 shadow-sm">
          <h3 className="text-sm font-semibold">처리 필요 항목</h3>
          <div className="mt-3 divide-y">
            {todos.map((todo) => (
              <div
                key={todo.title}
                className="flex min-w-0 items-center justify-between gap-2 py-2"
              >
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{
                      background: todo.count > 0 ? "#b88737" : "#2f8f4e",
                    }}
                  />
                  {todo.title}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="whitespace-nowrap text-sm font-semibold tabular-nums">
                    {todo.count > 0 ? `${todo.count}건 대기` : "완료"}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="print:hidden"
                    onClick={() => navigate(sectionPath(todo.section))}
                  >
                    이동
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white p-6 shadow-sm">
          <h3 className="text-sm font-semibold">프로그램별 매출 비중</h3>
          {share.length === 0 ? (
            <p className="mt-4 text-sm font-medium text-muted-foreground">
              표시할 데이터가 없습니다.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {share.map((entry) => (
                <div key={entry.name}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{entry.name}</span>
                    <span className="font-semibold tabular-nums text-gray-600">
                      {formatMoney(entry.amount)} · {entry.pct}%
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full bg-muted">
                    <div
                      className="h-2 bg-primary"
                      style={{ width: `${entry.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">항목별 집계 요약</h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="print:hidden"
              aria-label="항목별 집계 요약 엑셀 다운로드"
              onClick={exportSummary}
            >
              <Download aria-hidden="true" />
              엑셀
            </Button>
          </div>
          <AdminTableFrame label="항목별 집계 요약" className="mt-3">
            <TableHeader>
              <TableRow className="text-left hover:bg-transparent">
                <TableHead
                  scope="col"
                  className="whitespace-normal py-3 font-semibold"
                >
                  항목
                </TableHead>
                <TableHead
                  scope="col"
                  className="whitespace-normal py-3 text-right font-semibold"
                >
                  건수
                </TableHead>
                <TableHead
                  scope="col"
                  className="whitespace-normal py-3 text-right font-semibold"
                >
                  금액(원)
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.map((entry) => (
                <TableRow key={entry.label}>
                  <TableCell className="whitespace-normal py-3">
                    {entry.label}
                  </TableCell>
                  <TableCell className="py-3 text-right tabular-nums">
                    {entry.count.toLocaleString()}건
                  </TableCell>
                  <TableCell className="py-3 text-right font-medium tabular-nums">
                    {formatAmount(entry.amount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTableFrame>
        </div>
      </div>
    </div>
  );
}
