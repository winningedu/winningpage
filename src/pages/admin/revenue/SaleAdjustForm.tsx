// 매출조정 입력(REV-05#3). 매출 줄 하나의 실납부금액을 고친다.

import { useState } from "react";
import type { SaleTarget } from "#shared/sales-adjustment/contract.js";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/pages/admin/revenue/format";
import SaleTargetInfo from "@/pages/admin/revenue/SaleTargetInfo";
import { Field, Select } from "@/pages/admin/shared/formFields";

const TYPES = ["특수사항", "기타사항", "업무실수"];

export default function SaleAdjustForm({ target }: { target: SaleTarget }) {
  const [type, setType] = useState("특수사항");
  const [after, setAfter] = useState("");
  const [processor, setProcessor] = useState("");
  const [detail, setDetail] = useState("");

  return (
    <div>
      <SaleTargetInfo
        orderId={target.order_id}
        approveNo={target.approve_no}
        studentName={target.student_name}
        program={target.item_name}
        paidAt={target.paid_at}
        amount={target.paid_amount}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Field label="조정 유형">
          <Select value={type} onChange={setType} aria-label="조정 유형">
            {TYPES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="조정 전 금액">
          <Input value={formatMoney(target.paid_amount)} readOnly />
        </Field>
        <Field label="조정 후 금액">
          <Input
            inputMode="numeric"
            value={after}
            onChange={(event) => setAfter(event.target.value)}
          />
        </Field>
        <Field label="처리자">
          <Input
            value={processor}
            onChange={(event) => setProcessor(event.target.value)}
          />
        </Field>
      </div>
      <Field label="세부 내용">
        <Textarea
          rows={3}
          placeholder="환불 사유가 아닌 특수사항 / 기타사항 / 업무실수 등 구체적인 조정 내용을 입력하세요"
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
        />
      </Field>
    </div>
  );
}
