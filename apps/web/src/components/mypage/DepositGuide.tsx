import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatKRW } from "@/data/pricingCatalog";
import type { VirtualAccountInfo } from "@/hooks/usePaymentConfirmation";
import { copyToClipboard } from "@/lib/clipboard";
import { accountLabel, depositDeadlineInfo } from "@/lib/paymentReceiptFormat";

interface DepositGuideProps {
  virtualAccount: VirtualAccountInfo;
  // 입금 금액. 금액을 숨기는 학생 상세는 이 블록에서만 금액을 보여 준다.
  amount?: number;
}

const COPY_FEEDBACK_MS = 2000;

// 입금 대기 중인 가상계좌 주문의 입금 안내. 입금기한은 보는 사람 브라우저 시간대로 보인다.
export default function DepositGuide({
  virtualAccount,
  amount,
}: DepositGuideProps) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const accountNumber = String(virtualAccount.accountNumber || "").trim();
  const deadline = depositDeadlineInfo(virtualAccount.dueDate);
  const customerName = String(virtualAccount.customerName || "").trim();

  async function handleCopy() {
    if (!accountNumber) return;
    if (!(await copyToClipboard(accountNumber))) return;
    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
  }

  const rows = [
    ...(amount === undefined
      ? []
      : [{ label: "입금 금액", value: formatKRW(amount) }]),
    ...(customerName ? [{ label: "입금자명", value: customerName }] : []),
    {
      label: "입금기한",
      value: deadline.remaining
        ? `${deadline.text} (${deadline.remaining})`
        : deadline.text,
    },
  ];

  return (
    <div className="mt-5 rounded-lg bg-surface-04 px-4 py-4">
      <p className="text-[0.8125rem] font-semibold text-ink-sub">입금 안내</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <p className="min-w-0 break-keep wrap-anywhere text-[1rem] font-semibold text-ink">
          {accountLabel(virtualAccount)}
        </p>
        <button
          type="button"
          onClick={handleCopy}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-card"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? "복사되었습니다" : "계좌번호 복사하기"}
        </button>
      </div>
      <dl className="mt-3 flex flex-col gap-2">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-4">
            <dt className="shrink-0 text-[0.875rem] text-ink-sub">
              {row.label}
            </dt>
            <dd className="min-w-0 break-keep wrap-anywhere text-right text-[0.875rem] text-ink-strong">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
