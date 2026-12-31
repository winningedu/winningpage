// 텍스트 입력 필드 — docs/login-signup-renewal-spec.md §3.0/§3.3(C-1/D-2/E-1)/§5.1.
// 라벨(0.875rem/14px) + 입력(높이 3.25rem 기본/3.75rem variant, radius 0.75rem 고정 —
// 높이만 52/60px 두 계열이고 radius 12px는 시안 전 화면 공통) + 인풋 아래 우측 정렬 액션
// 링크 슬롯(예: "인증번호 보내기" — 인풋 풀폭 유지를 위해 입력 행이 아닌 하단 행에 배치,
// §시안 이탈 조정 T2) + 하단 헬퍼/에러/성공 3상태 메시지.
// active(border-primary)는 status(메시지 색)와 별개 개념이다 — C-1 에러 상태에서도
// 필드 테두리는 #d7d7d7 그대로 유지되는 반면, E-3(연결코드 인식) 같은 화면은 메시지 상태와
// 무관하게 테두리만 primary로 바뀐다. 그래서 border 강조는 별도 active prop으로 제어한다.
//
// 모션(impeccable animate): status가 'default'/'success'에서 'error'로 "전환되는 순간"에만
// 입력 행에 1회 shake를 준다(이미 error인 상태가 유지되며 메시지 텍스트만 바뀌는 경우는
// 재생하지 않음 — 매 렌더 반복 재생은 피로도를 유발). 헬퍼/에러/성공 메시지는 등장 시
// auth-message-enter로 살짝 페이드-라이즈한다. 두 클래스 모두 index.css에서
// prefers-reduced-motion: reduce 시 애니메이션이 꺼진다.
import { type InputHTMLAttributes, useEffect, useRef, useState } from "react";

type TextFieldSize = "default" | "lg" | "perf";
type TextFieldStatus = "default" | "error" | "success";

const SIZE_CLASSES: Record<TextFieldSize, string> = {
  default: "h-13 rounded-xl border-line px-5 text-base", // 52px, radius 12px, 텍스트 16px
  lg: "h-perf-inset rounded-xl border-line px-5 text-base", // 60px, radius 12px, 텍스트 16px
  // 인앱(수행평가) 폼 전용 — docs/수행평가-상세-명세.md §5.5/§7.3 실측(3754:3206).
  // 높이 2.5rem(40)·radius 0.5rem(8)·텍스트 0.875rem(14)·보더 performance-line(#d9d9d9,
  // 전역 line #d7d7d7과 다른 값)·배경 performance-bubble(#f8f7f5). default/lg와 별개 계열이므로
  // 여기 값만 바꿔도 기존 회원가입/로그인 폼(52·60px 계열)에는 영향 없다.
  perf: "h-10 rounded-lg border-performance-line bg-performance-bubble px-4 text-sm",
};

const STATUS_TEXT_CLASSES: Record<TextFieldStatus, string> = {
  default: "text-ink-sub", // 회색 헬퍼
  error: "text-error", // 빨강
  success: "text-accent", // 파랑(유효)
};

// 커스텀 prop. size/onChange/value/className은 네이티브 <input> 속성과 이름이 겹치되
// 타입·시맨틱이 다르므로(size: variant 문자열 vs number, onChange: (value: string) => void
// vs ChangeEventHandler, value: string 단일 vs 네이티브의 string|number|readonly string[],
// className: wrapper div용 vs input용) 아래 TextFieldProps에서 네이티브 쪽을 Omit하고
// 이 인터페이스로 덮어쓴다.
interface TextFieldOwnProps {
  label?: string;
  size?: TextFieldSize;
  value?: string;
  onChange?: (value: string) => void;
  labelClassName?: string;
  active?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  helperText?: string;
  status?: TextFieldStatus;
  /** 안내 줄의 role. 바로 알려야 하는 오류는 "alert". */
  helperRole?: "status" | "alert";
  /** wrapper(가장 바깥 div)에 적용되는 className. `<input>` 자체의 클래스는 컴포넌트가
   *  내부에서 계산한다(SIZE_CLASSES 등) — 그래서 네이티브 className과 시맨틱이 다르다. */
  className?: string;
}

// placeholder, type, disabled, readOnly, autoComplete, autoCapitalize, spellCheck,
// required, maxLength, pattern, onBlur, onKeyDown 등 나머지 네이티브 <input> 속성은
// 전부 여기서 상속돼 {...rest}로 그대로 흐른다(수동 재선언 불필요). maxLength는 네이티브
// 그대로 — 초과분은 브라우저가 입력 자체를 막는다(잘라내기가 아니다).
type TextFieldProps = TextFieldOwnProps &
  Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "size" | "onChange" | "value" | "className"
  >;

// auth-field-shake(index.css)가 --duration-slow(320ms) 토큰으로 재생되는 애니메이션이라
// shake 클래스를 떼는 타이밍도 같은 값이어야 한다 — 어긋나면 애니메이션이 끝나기 전에
// 클래스가 빠지거나(끊겨 보임), 끝난 뒤에도 한동안 클래스가 남아있게 된다.
const SHAKE_DURATION_MS = 320;

export default function TextField({
  label,
  id,
  name,
  value,
  onChange,
  size = "default", // 'default' | 'lg' | 'perf'(인앱 2.5rem/40px)
  // 라벨 텍스트 색 오버라이드. 기본값이 기존 전 호출부의 하드코딩(text-ink)과 동일해
  // 이 prop을 안 주는 기존 화면은 전혀 영향받지 않는다. 수행평가 STEP1 폼(§5.5 단정
  // "필수 라벨은 라벨 전체가 #991e1e")처럼 필수/선택 라벨 색이 갈리는 화면 전용 확장.
  labelClassName = "text-ink",
  active = false, // true면 border-primary(예: E-3 코드 인식 상태)
  actionLabel, // 우측 액션 링크 텍스트(예: '인증번호 보내기' / '인증번호 다시 보내기')
  onAction,
  actionDisabled = false,
  helperText,
  status = "default", // 'default' | 'error' | 'success'
  helperRole = "status",
  disabled = false,
  className = "",
  ...rest
}: TextFieldProps) {
  const fieldId = id || name;
  const [shake, setShake] = useState(false);
  const prevStatusRef = useRef(status);

  useEffect(() => {
    if (status === "error" && prevStatusRef.current !== "error") {
      setShake(true);
      const timer = window.setTimeout(() => setShake(false), SHAKE_DURATION_MS);
      prevStatusRef.current = status;
      return () => window.clearTimeout(timer);
    }

    prevStatusRef.current = status;
  }, [status]);

  return (
    <div className={className}>
      {label && (
        <label
          htmlFor={fieldId}
          className={`mb-2 block text-[0.875rem] font-medium ${labelClassName}`}
        >
          {label}
        </label>
      )}

      <input
        {...rest}
        id={fieldId}
        name={name}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        disabled={disabled}
        aria-describedby={
          [rest["aria-describedby"], helperText && `${fieldId}-helper`]
            .filter(Boolean)
            .join(" ") || undefined
        }
        aria-invalid={status === "error"}
        className={`w-full border text-ink outline-hidden transition placeholder:text-ink-sub focus:border-primary disabled:cursor-not-allowed disabled:bg-surface-footer ${SIZE_CLASSES[size] || SIZE_CLASSES.default} ${active ? "border-primary" : ""} ${shake ? "auth-field-shake" : ""}`}
      />

      {actionLabel && (
        // 인풋 풀폭 유지를 위해 액션 링크를 입력 행이 아닌 하단 우측 정렬 행으로 배치
        // (시안 §3.3 C-1/D-2/E-1 공통: 인풋은 항상 풀폭, 액션은 인풋 아래 우측).
        // 터치 히트영역 확장은 TextLinkButton과 동일한 px-1 py-2 -mx-1 -my-2 관례를 따른다.
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={onAction}
            disabled={actionDisabled}
            className="inline-flex items-center px-1 py-2 -mx-1 -my-2 whitespace-nowrap text-xs font-normal text-ink underline underline-offset-2 disabled:cursor-not-allowed disabled:text-line"
          >
            {actionLabel}
          </button>
        </div>
      )}

      {helperText && (
        // role 이 다르면 다른 요소다. 읽어 주는 방식이 한 요소 안에서 바뀌지 않는다.
        <p
          key={helperRole}
          id={`${fieldId}-helper`}
          role={helperRole}
          className={`auth-message-enter mt-2 break-keep text-xs ${STATUS_TEXT_CLASSES[status] || STATUS_TEXT_CLASSES.default}`}
        >
          {helperText}
        </p>
      )}
    </div>
  );
}
