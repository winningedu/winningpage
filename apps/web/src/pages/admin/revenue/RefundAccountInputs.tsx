// 관리자가 환불받을 계좌(은행, 계좌번호, 예금주)를 넣는 세 칸. 환불 금액 계산 창과 수동처리 창이 같이 쓴다.

import { ACCOUNT_NUMBER_MAX_LENGTH } from "@winning/shared/refund/contract.js";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { BANK_OPTIONS } from "@/lib/paymentReceiptFormat";

interface RefundAccountInputsProps {
  bank: string;
  account: string;
  holder: string;
  onBankChange: (value: string) => void;
  onAccountChange: (value: string) => void;
  onHolderChange: (value: string) => void;
}

// 토스 계좌번호 제약(숫자만, 최대 20자). 서버도 같은 값으로 거른다.

export default function RefundAccountInputs({
  bank,
  account,
  holder,
  onBankChange,
  onAccountChange,
  onHolderChange,
}: RefundAccountInputsProps) {
  return (
    <div className="grid gap-2">
      <NativeSelect
        aria-label="환불 은행"
        value={bank}
        onChange={(event) => onBankChange(event.target.value)}
      >
        <NativeSelectOption value="">은행 선택</NativeSelectOption>
        {BANK_OPTIONS.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Input
        aria-label="환불 계좌번호"
        inputMode="numeric"
        value={account}
        onChange={(event) =>
          onAccountChange(
            event.target.value
              .replace(/[^0-9]/g, "")
              .slice(0, ACCOUNT_NUMBER_MAX_LENGTH),
          )
        }
      />
      <Input
        aria-label="예금주"
        value={holder}
        onChange={(event) => onHolderChange(event.target.value)}
      />
    </div>
  );
}
