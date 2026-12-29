/**
 * ConditionalTextInput
 *
 * 1줄 입력과 멀티라인(textarea)을 한 컴포넌트로 처리한다 (`multiline` prop).
 * 1줄 입력은 2.75rem 높이, 글자는 이용 화면 기준(text-app-card-title)이다.
 *
 * 상태 (SPEC-fd-ver3-v2 §9-A2):
 *   default border #D7D7D7 / placeholder #D7D7D7
 *   hover   border #B0B0B0
 *   focus   border #013262 + outline 2px #0B84FD 30%
 *   filled  텍스트 #181D24
 *   error   border #D92D20 (스타일만, 검증 로직 없음)
 */
import { useId } from "react";

interface ConditionalTextInputProps {
  label?: string;
  placeholder?: string;
  value?: string | null;
  onChange?: (value: string) => void;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
  error?: boolean;
  errorMessage?: string;
}

export default function ConditionalTextInput({
  label,
  placeholder,
  value,
  onChange,
  multiline = false,
  rows = 3,
  disabled = false,
  error = false,
  errorMessage,
}: ConditionalTextInputProps) {
  const inputId = useId();
  // 세로 padding 은 multiline 에만 남긴다. 1줄 입력은 input 이 박스 2.75rem 을 그대로 채워야
  // (h-full) 누를 수 있는 영역이 44px 이 된다.
  const boxClass = [
    "flex w-full max-w-248 rounded-perf-modal border bg-white px-5 transition-[border-color,box-shadow] duration-150",
    multiline ? "h-26.25 items-start py-3.5" : "h-11 items-center",
    error
      ? "border-[#D92D20]"
      : "border-line hover:border-[#B0B0B0] focus-within:border-primary",
    "focus-within:outline-solid focus-within:outline-2 focus-within:outline-accent/30",
    disabled ? "cursor-not-allowed border-line bg-[#F5F5F5]" : "",
  ].join(" ");

  // h-full: input 기본 높이로는 박스 상하가 클릭 불감대가 된다
  // (박스에 포커스 위임이 없어 그 영역을 눌러도 커서가 들어가지 않는다).
  const fieldClass =
    "h-full w-full bg-transparent text-app-card-title font-normal text-ink-title placeholder:text-line focus:outline-hidden disabled:cursor-not-allowed";

  return (
    <div className="flex w-full flex-col items-start gap-3">
      {label && (
        <label
          htmlFor={inputId}
          className="text-base font-medium leading-5 text-ink"
        >
          {label}
        </label>
      )}

      <div className={boxClass}>
        {multiline ? (
          <textarea
            id={inputId}
            rows={rows}
            value={value ?? ""}
            onChange={(event) => onChange?.(event.target.value)}
            placeholder={placeholder}
            disabled={disabled}
            className={`${fieldClass} resize-none`}
          />
        ) : (
          <input
            id={inputId}
            type="text"
            value={value ?? ""}
            onChange={(event) => onChange?.(event.target.value)}
            placeholder={placeholder}
            disabled={disabled}
            className={fieldClass}
          />
        )}
      </div>

      {error && errorMessage && (
        <p className="text-[0.75rem] font-medium leading-[1.4] text-[#D92D20]">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
