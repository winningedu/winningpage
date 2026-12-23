// 대상 조회(REV-05#2). 수강자명, 주문번호, 승인번호로 매출 줄을 찾고 줄마다 매출조정과 매출취소를 연다.

import { useQuery } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import {
  SALE_TARGET_LIMIT,
  type SaleTarget,
} from "@winning/shared/sales-adjustment/contract.js";
import { type FormEvent, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError } from "@/lib/http/client";
import { cn } from "@/lib/utils";
import { saleTargetsQuery } from "@/pages/admin/revenue/salesAdjustApi";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { formatAmount } from "@/pages/admin/shared/formatAmount";
import { ActionButton } from "@/pages/admin/shared/formFields";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

interface SaleTargetSearchProps {
  /** 취소하지 않은 줄의 버튼을 눌렀다. lines 는 그 주문의 줄 전부다. */
  onPick: (
    kind: "adjust" | "cancel",
    target: SaleTarget,
    lines: SaleTarget[],
  ) => void;
  /** 새로 조회하거나 고를 수 없는 건을 눌러 고른 대상을 버린다. */
  onReset: () => void;
}

const MONEY_COLUMN = "실납부금액";

const COLUMNS = [
  "주문번호",
  "승인번호",
  "수강자명",
  "프로그램",
  "결제일시",
  "실납부금액",
  "관리",
];

export default function SaleTargetSearch({
  onPick,
  onReset,
}: SaleTargetSearchProps) {
  // 매출 줄의 매출조정, 매출취소 버튼이 주문번호를 q 로 싣고 온다(REV-01#16.1). 있으면 칸을 채우고 바로 찾는다.
  const [searchParams] = useSearchParams();
  const linked = searchParams.get("q")?.trim() ?? "";
  const [typed, setTyped] = useState(linked);
  const [keyword, setKeyword] = useState(linked);
  const [notice, setNotice] = useState("");
  const query = useQuery(saleTargetsQuery(keyword));
  const queryError =
    query.error instanceof ApiError
      ? query.error.detail
      : "대상을 조회하지 못했어요.";
  const message = notice || (query.error ? queryError : "");

  function pick(kind: "adjust" | "cancel", target: SaleTarget) {
    setNotice(target.cancelled ? "이미 취소된 매출 건입니다." : "");
    if (target.cancelled) onReset();
    else {
      const lines = (query.data?.items ?? []).filter(
        (line) => line.order_id === target.order_id,
      );
      onPick(kind, target, lines);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = typed.trim();
    setNotice(
      next === "" ? "이름, 주문번호 또는 승인번호를 입력해주세요." : "",
    );
    onReset();
    if (next === "") return;
    // 같은 검색어를 다시 누르면 새로 읽는다.
    if (next === keyword) void query.refetch();
    else setKeyword(next);
  }

  return (
    <section aria-label="대상 조회" className="mb-6 bg-white p-6 shadow-sm">
      <h2 className="mb-3 text-base font-semibold">대상 조회</h2>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="이름, 주문번호, 승인번호"
          placeholder="이름 / 주문번호 / 승인번호 입력"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          className="h-9 w-full sm:w-80"
        />
        <Button type="submit" variant="outline" size="lg">
          조회
        </Button>
      </form>
      {message && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {message}
        </p>
      )}
      {keyword !== "" && query.isPending && (
        <AdminTableSkeleton
          columns={COLUMNS.length}
          label="대상을 조회하는 중입니다."
        />
      )}
      {query.data?.truncated && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          조건에 맞는 주문이 많아 {SALE_TARGET_LIMIT}건까지만 보입니다. 이름이나
          주문번호를 더 자세히 입력해주세요.
        </p>
      )}
      {query.data && <TargetTable targets={query.data.items} onPick={pick} />}
    </section>
  );
}

function TargetTable({
  targets,
  onPick,
}: {
  targets: SaleTarget[];
  onPick: (kind: "adjust" | "cancel", target: SaleTarget) => void;
}) {
  return (
    <div className="mt-4">
      <AdminTableFrame label="대상 조회 결과" className="min-w-[55rem]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {COLUMNS.map((name) => (
              <TableHead
                key={name}
                scope="col"
                className={cn(
                  "px-3 py-3 font-semibold",
                  name === MONEY_COLUMN && "text-right tabular-nums",
                )}
              >
                {name === MONEY_COLUMN ? `${name}(원)` : name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {targets.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={COLUMNS.length}
                className="py-12 text-center text-muted-foreground"
              >
                등록된 데이터가 없습니다.
              </TableCell>
            </TableRow>
          ) : (
            targets.map((target) => (
              <TableRow key={target.order_item_id}>
                <TableCell className="px-3 py-3">{target.order_id}</TableCell>
                <TableCell className="px-3 py-3">
                  {target.approve_no ?? "-"}
                </TableCell>
                <TableCell className="px-3 py-3">
                  {target.student_name ?? "-"}
                </TableCell>
                <TableCell className="px-3 py-3">{target.item_name}</TableCell>
                <TableCell className="px-3 py-3">
                  {target.paid_at ? formatDateTimeDotted(target.paid_at) : "-"}
                </TableCell>
                <TableCell className="px-3 py-3 text-right tabular-nums">
                  {formatAmount(target.paid_amount)}
                </TableCell>
                <TableCell className="px-3 py-3">
                  <div className="flex gap-2">
                    <ActionButton
                      variant="light"
                      onClick={() => onPick("adjust", target)}
                    >
                      매출조정
                    </ActionButton>
                    <ActionButton
                      variant="light"
                      onClick={() => onPick("cancel", target)}
                    >
                      매출취소
                    </ActionButton>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </AdminTableFrame>
    </div>
  );
}
