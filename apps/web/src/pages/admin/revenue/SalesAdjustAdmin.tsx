// 매출조정과 매출취소 화면(REV-05). 매입이 확정되기 전의 오류, 중복결제를 바로잡는다. 돈을 돌려주는 일은 환불(REV-01-2)로만 한다.

import { useQueryClient } from "@tanstack/react-query";
import type { SaleTarget } from "@winning/shared/sales-adjustment/contract.js";
import { useState } from "react";
import RefundAmountDialog from "@/pages/admin/revenue/RefundAmountDialog";
import SaleAdjustForm from "@/pages/admin/revenue/SaleAdjustForm";
import SaleCancelForm from "@/pages/admin/revenue/SaleCancelForm";
import {
  SaleAdjustmentList,
  SaleCancellationList,
} from "@/pages/admin/revenue/SalesAdjustLists";
import SaleTargetSearch from "@/pages/admin/revenue/SaleTargetSearch";
import { refreshSales } from "@/pages/admin/revenue/salesAdjustApi";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { ActionButton } from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

interface Selection {
  kind: "adjust" | "cancel";
  target: SaleTarget;
  lines: SaleTarget[];
}

export default function SalesAdjustAdmin() {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [notice, setNotice] = useState("");
  const [refundRequestId, setRefundRequestId] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const canEdit = useCanEditSection();

  function reset() {
    setSelection(null);
    setNotice("");
  }

  return (
    <div>
      <AdminPageHeader title="매출조정/매출취소" />
      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <p role="note" className="text-sm">
          이미 결제 매입이 확정된 건은 여기서 취소하지 말고 환불관리(환불처리)로
          진행해주세요. 매출조정/매출취소는 매입 확정 전 오류, 중복결제 등 내부
          정정 용도입니다.
        </p>
      </div>
      <SaleTargetSearch
        onPick={(kind, target, lines) => {
          setNotice("");
          setSelection({ kind, target, lines });
        }}
        onReset={reset}
      />
      <section
        aria-label="처리 내용 입력"
        className="mb-6 bg-white p-6 shadow-sm"
      >
        <h2 className="mb-3 text-base font-semibold">처리 내용 입력</h2>
        {selection?.kind === "adjust" && (
          <SaleAdjustForm
            key={selection.target.order_item_id}
            target={selection.target}
            onClose={reset}
          />
        )}
        {selection?.kind === "cancel" && (
          <SaleCancelForm
            key={selection.target.order_id}
            target={selection.target}
            lines={selection.lines}
            onClose={reset}
            onRefund={setRefundRequestId}
          />
        )}
        {!selection && (
          <ActionButton
            disabled={!canEdit}
            onClick={() => setNotice("먼저 대상을 조회 후 선택해주세요.")}
          >
            완료
          </ActionButton>
        )}
        {notice && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {notice}
          </p>
        )}
      </section>
      {refundRequestId !== null && (
        <RefundAmountDialog
          refundRequestId={refundRequestId}
          onClose={() => setRefundRequestId(null)}
          onChanged={() => void refreshSales(queryClient)}
        />
      )}
      <SaleAdjustmentList />
      <SaleCancellationList />
    </div>
  );
}
