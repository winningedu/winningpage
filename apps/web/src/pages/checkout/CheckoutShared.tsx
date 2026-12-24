import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { ScrollArea } from "@/components/ui/scroll-area";

interface AgreementCheckRowProps {
  label: ReactNode;
  body: ReactNode;
  checked: boolean;
  expanded: boolean;
  onToggleCheck: () => void;
  onToggleExpand: () => void;
}

// 학부모 결제 화면(ParentCheckout), 학생 결제 화면(StudentCheckout)이 같이 쓰는 조각.
// ParentCheckout 에 있던 것을 그대로 옮겼다.

export const PAY_METHODS: {
  key: string;
  label: string;
  tossMethod: "CARD" | "VIRTUAL_ACCOUNT";
}[] = [
  { key: "tosspay", label: "토스페이", tossMethod: "CARD" },
  { key: "card", label: "신용/체크카드", tossMethod: "CARD" },
  { key: "virtual", label: "가상계좌", tossMethod: "VIRTUAL_ACCOUNT" },
];

// MyPage 섹션 헤딩(ParentPaymentsTab.tsx 등)과 위계를 맞추기 위해 반응형 확대를
// 의도적으로 제거했다(사용자 확정, 2026-08-19), sm:2rem 이면 h1과 같은 크기가 된다.
// 토스는 가상계좌 환불 때 예금주가 결제한 구매자명과 같은지 본다(공식 문서). 그래서 결제창에는 결제자의 프로필 이름을 넘기고, 이름이 없으면 대신 채울 값 없이 결제를 막는다.
export const PAYER_NAME_MISSING_TEXT =
  "결제자 이름이 없어 결제할 수 없습니다. 내 정보에서 이름을 확인해 주세요.";

// 서버가 X-Time-Zone 헤더가 없다는 이유로 결제 진입 전에 돌려주는 TIME_ZONE_REQUIRED 의 안내 문구.
export const TIME_ZONE_REQUIRED_TEXT =
  "시간대를 확인할 수 없어요. 페이지를 새로 고친 뒤 다시 시도해 주세요.";

export const SECTION_HEADING =
  "text-[1.5rem] font-semibold leading-[1.3] tracking-[-0.02em] text-ink";

// 결제 화면에서 동의받는 문서 3종, public.terms 단일 원본(fn_agree_payment_terms,
// usePaymentAgreementHistory와 같은 code). refund_notice는 이용약관 제33조의1(환불 규정)
// 사본, payment_terms, payment_consent는 한 체크박스로 묶어 이어 붙여 보여준다.
export const PAYMENT_TERM_CODES = [
  "refund_notice",
  "payment_terms",
  "payment_consent",
] as const;

// 결제 약관 동의 체크박스 1행, Figma 1882:10111 실측("[구매 전 안내사항]" /
// "결제 서비스 이용 약관, 개인정보 처리 동의", 둘 다 필수 + 펼침 화살표 +
// "위 내용을 모두 확인하였습니다."). 본문은 펼쳐야 보이는 아코디언, 페이지
// 이동(AgreementRow, 가입 화면용)이 아니라 DB에서 읽은 본문을 그 자리에서
// 보여주는 방식으로 시안 화살표를 그대로 재현한다.
export function AgreementCheckRow({
  label,
  body,
  checked,
  expanded,
  onToggleCheck,
  onToggleExpand,
}: AgreementCheckRowProps) {
  return (
    <div className="rounded-xl border border-line">
      <div className="flex items-center gap-3 px-4 py-3.5">
        <label className="flex flex-1 cursor-pointer items-center gap-3 text-left">
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggleCheck}
            className="sr-only"
          />
          <span
            aria-hidden="true"
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition ${
              checked
                ? "border-primary bg-primary text-white"
                : "border-line bg-white text-transparent"
            }`}
          >
            <Check size={14} strokeWidth={3} />
          </span>
          <span className="text-[0.8125rem] text-ink">
            <span className="mr-1.5 font-semibold text-primary">필수</span>
            {label}
          </span>
        </label>
        <button
          type="button"
          aria-label={`${label} 본문 ${expanded ? "접기" : "펼치기"}`}
          onClick={onToggleExpand}
          className="shrink-0 rounded-sm p-1 text-ink-sub transition hover:bg-surface-04"
        >
          <ChevronDown
            size={18}
            className={`transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </button>
      </div>
      {expanded && (
        <ScrollArea className="max-h-60 whitespace-pre-line break-keep border-t border-line px-4 py-3 text-[0.75rem] leading-relaxed text-ink-sub">
          {body}
        </ScrollArea>
      )}
    </div>
  );
}

// 요청을 불러오지 못했거나(RLS/네트워크/삭제) 더 이상 진행할 수 없는 상태(이미
// 승인, 반려됐거나 주문이 pending 이 아님)일 때 공통으로 쓰는 안내 화면.
export function OrderNotActionable({ text }: { text: ReactNode }) {
  const navigate = useNavigate();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-white pt-16 text-center">
      <p className="text-[1rem] font-semibold leading-[1.4] text-ink sm:text-[1.25rem]">
        {text}
      </p>
      <button
        type="button"
        onClick={() => navigate("/mypage")}
        className="mt-8 rounded-xl bg-primary px-8 py-3.5 text-[0.875rem] font-semibold leading-5 text-white transition hover:brightness-125"
      >
        마이페이지로 이동
      </button>
    </main>
  );
}
