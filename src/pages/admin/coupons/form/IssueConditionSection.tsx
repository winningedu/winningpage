import { useId } from "react";
import {
  ISSUE_CONDITION_LABEL,
  ISSUE_CONDITIONS,
} from "@/pages/admin/coupons/copy";

// 자동발급 쿠폰의 발행 대상(CPN-03#3). 지금 저장할 수 있는 조건은 신규 회원가입
// (grant_on_signup)뿐이라 나머지는 고르지 못하게 둔다.
export default function IssueConditionSection() {
  const name = useId();

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">
        {ISSUE_CONDITION_LABEL}
      </legend>
      {ISSUE_CONDITIONS.map((condition, index) => (
        <label
          key={condition}
          className="inline-flex items-center gap-2 text-sm"
        >
          <input
            type="radio"
            name={name}
            className="accent-primary"
            checked={index === 0}
            disabled={index > 0}
            readOnly
          />
          {condition}
        </label>
      ))}
    </fieldset>
  );
}
