import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError } from "@/lib/http/client";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { toastError, toastSuccess } from "@/pages/admin/shared/adminToast";
import { formatValue } from "@/pages/admin/shared/csvExport";
import { ActionButton, Field, Select } from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import type {
  SettlementDailyQuery,
  SettlementDay,
} from "../../../../shared/revenue/settlement.js";
import { closeSettlement, settlementDailyQuery, settlementKeys } from "./api";

// ---------------------------------------------------------------------------
// 일일 정산(REV-06). 날짜마다 매출과 환불 합계를 보이고, 지난 미마감 날을 마감한다.
// 날짜는 서버가 플랫폼 시간대(app_settings.settlement_time_zone)로 자른 달력 날짜라 그대로 보인다.
// ---------------------------------------------------------------------------

// REV-06#2 의 칸 순서. 관리 칸은 줄 버튼이다.
const COLUMNS = [
  "번호",
  "정산일",
  "판매금액",
  "감면액",
  "실납부금액",
  "환불금액",
  "순매출액",
  "상태",
  "관리",
] as const;

const AMOUNT_KEYS = [
  "sale_amount",
  "discount_amount",
  "paid_amount",
  "refund_amount",
  "net_amount",
] as const;

const STATUS_LABEL: Record<SettlementDay["status"], string> = {
  closed: "마감완료",
  open: "미마감",
  in_progress: "진행중",
};

export default function DailySettlementAdmin() {
  const canEdit = useCanEditSection();
  // 조회 기간(시작일, 종료일)과 상태 필터(REV-06#3). 빈 값은 조건에서 뺀다.
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const filters: SettlementDailyQuery = {
    ...(from && { from }),
    ...(to && { to }),
    ...((status === "closed" || status === "open") && { status }),
  };
  const query = useQuery(settlementDailyQuery(filters));
  const days = query.data ?? [];
  const error = query.error
    ? query.error instanceof ApiError
      ? query.error.detail
      : "일일 정산을 불러오지 못했어요."
    : "";
  const queryClient = useQueryClient();
  // 마감 뒤에는 목록과 메뉴 배지, 대시보드 "일일정산 미마감 건"을 같이 다시 읽는다(모두 settlementKeys.all 아래다).
  const close = useMutation({
    mutationFn: closeSettlement,
    onSuccess: (row) => {
      toastSuccess(`${row.settlement_date} 정산이 마감 처리되었습니다.`);
    },
    onError: (failure) => {
      toastError(
        failure instanceof ApiError
          ? failure.detail
          : "일일 정산을 마감하지 못했어요.",
      );
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: settlementKeys.all }),
  });

  return (
    <div>
      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-[10rem]">
            <Field label="시작일">
              <Input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="h-10 font-medium"
              />
            </Field>
          </div>
          <div className="w-[10rem]">
            <Field label="종료일">
              <Input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="h-10 font-medium"
              />
            </Field>
          </div>
          <div className="w-[10rem]">
            <Field label="상태">
              <Select value={status} onChange={setStatus}>
                <option value="">전체 상태</option>
                <option value="closed">마감완료</option>
                <option value="open">미마감</option>
              </Select>
            </Field>
          </div>
          <ActionButton
            variant="light"
            onClick={() => {
              setFrom("");
              setTo("");
              setStatus("");
            }}
          >
            초기화
          </ActionButton>
        </div>
        <h1 className="mt-4 text-xl font-semibold">일일 정산</h1>
      </div>

      {error && (
        <div role="alert" className="mb-4 text-sm font-medium text-red-600">
          {error}
        </div>
      )}

      {query.isPending ? (
        <AdminTableSkeleton
          columns={COLUMNS.length}
          label="일일 정산을 불러오는 중입니다."
        />
      ) : (
        !error && (
          <div className="bg-white p-6 shadow-sm">
            <AdminTableFrame label="일일 정산" className="min-w-[55rem]">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {COLUMNS.map((name) => (
                    <TableHead
                      key={name}
                      scope="col"
                      className="px-3 py-3 text-left font-semibold whitespace-normal"
                    >
                      {name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {days.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={COLUMNS.length}
                      className="py-12 text-center text-muted-foreground"
                    >
                      등록된 데이터가 없습니다.
                    </TableCell>
                  </TableRow>
                ) : (
                  days.map((row, index) => (
                    <TableRow key={row.settlement_date}>
                      <TableCell className="px-3 py-3">{index + 1}</TableCell>
                      <TableCell className="px-3 py-3">
                        {row.settlement_date}
                      </TableCell>
                      {AMOUNT_KEYS.map((key) => (
                        <TableCell key={key} className="px-3 py-3">
                          {formatValue(row[key], "money")}
                        </TableCell>
                      ))}
                      <TableCell className="px-3 py-3">
                        {STATUS_LABEL[row.status]}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        {canEdit && row.status === "open" && (
                          <ActionButton
                            disabled={close.isPending}
                            onClick={() => close.mutate(row.settlement_date)}
                          >
                            마감 처리
                          </ActionButton>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </AdminTableFrame>
          </div>
        )
      )}
    </div>
  );
}
