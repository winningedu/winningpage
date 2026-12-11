// 매출조정과 매출취소 화면(REV-05). 매입이 확정되기 전의 오류, 중복결제를 바로잡는다. 돈을 돌려주는 일은 환불(REV-01-2)로만 한다.

import { useState } from "react";
import SaleTargetSearch from "@/pages/admin/revenue/SaleTargetSearch";
import { ActionButton } from "@/pages/admin/shared/formFields";

export default function SalesAdjustAdmin() {
  const [notice, setNotice] = useState("");

  return (
    <div>
      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <h1 className="text-xl font-semibold">매출조정/매출취소</h1>
        <p role="note" className="mt-3 rounded-md bg-muted px-4 py-3 text-sm">
          이미 결제 매입이 확정된 건은 여기서 취소하지 말고 환불관리(환불처리)로
          진행해주세요. 매출조정/매출취소는 매입 확정 전 오류, 중복결제 등 내부
          정정 용도입니다.
        </p>
      </div>
      <SaleTargetSearch />
      <section
        aria-label="처리 내용 입력"
        className="mb-6 bg-white p-6 shadow-sm"
      >
        <h2 className="mb-3 font-semibold">처리 내용 입력</h2>
        <ActionButton
          onClick={() => setNotice("먼저 대상을 조회 후 선택해주세요.")}
        >
          완료
        </ActionButton>
        {notice && (
          <p role="alert" className="mt-3 text-sm font-medium text-red-600">
            {notice}
          </p>
        )}
      </section>
    </div>
  );
}
