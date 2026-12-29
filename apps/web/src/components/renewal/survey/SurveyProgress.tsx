/**
 * SurveyProgress
 *
 * 사용자 확정 사양(2026-08-03): 미완료/완료 둘 다 **클릭 가능한 버튼**이다.
 * - 미완료: "모든 항목에 응답해주세요" — 클릭하면 다음 스텝으로 넘어가지 않고
 *   첫 미응답 문항으로 스크롤 + 하이라이트한다(호출부 책임, `useUnansweredNavigation` 참고).
 * - 완료: "N개 항목이 남았어요"(마지막 스텝은 "진단 결과 보기") — 클릭하면 다음으로 이동.
 *
 * 상태는 바탕색으로만 구분한다. 미완료도 누를 수 있는 버튼이라 흰 글자 대비가
 * 4.5:1 이상인 ink-sub 를 쓰고, 완료는 primary 를 쓴다.
 */
interface SurveyProgressProps {
  complete?: boolean;
  label?: string;
  onClick?: () => void;
  /** a request is running: the button is disabled and marked aria-busy */
  busy?: boolean;
}

export default function SurveyProgress({
  complete,
  label,
  onClick,
  busy = false,
}: SurveyProgressProps) {
  const bannerClass =
    "flex h-12 w-full items-center justify-center rounded-xl px-6 py-2 text-center text-app-card-title font-semibold text-white transition-colors duration-150 sm:px-18.75 focus:outline-hidden focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  const stateClass = complete
    ? "bg-primary hover:bg-[#01274D] active:scale-[0.99] active:bg-[#001C38]"
    : "bg-ink-sub hover:bg-ink active:bg-ink-dark";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy}
      className={`${bannerClass} ${stateClass} disabled:cursor-not-allowed disabled:opacity-60`}
    >
      {label}
    </button>
  );
}
