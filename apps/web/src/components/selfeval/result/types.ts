import type { TenantBlockReason } from "@/lib/tenantBlock";

// 모델을 부르는 한 단계(분석 run, 생성, 검증)의 실행 루프(순수 상태 머신).
// 성장설계 generationEngine 의 단일 단계 판이다. React 와 타이머를 주입받아 테스트한다.
//
//   idle    --start-->  running
//   running --ok------> done
//   running --STEP_RUNNING--> waiting(3초) --> running, 최대 20회 뒤 failed
//   running --ATTEMPTS_EXHAUSTED, extra.terminal--> terminal(세션 종결, 재시도 없음)
//   running --QUOTA_EXHAUSTED, NO_ENTITLEMENT, REGENERATE_EXHAUSTED--> blocked(안내만)
//   running --모델 실패, STEP_ORDER, 타임아웃, 네트워크, 그 밖--> failed
//   failed  --retry--> running

type FlowPhase =
  | "idle"
  | "running"
  | "waiting"
  | "failed"
  | "terminal"
  | "blocked"
  | "done";

export interface FlowState<T> {
  phase: FlowPhase;
  data: T | null;
  /** 이 단계의 모델 호출 누계(서버가 알려 준 값, 상한 10). */
  attempts: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  /** 검증 실패에서 차감을 되돌렸는지. 서버가 알려 줄 때만 값이 있다. */
  reversed: boolean | null;
  /** STEP_ORDER 가 알려 준 세션의 현재 단계. */
  orderStep: number | null;
  /** 이용 거부 응답의 스쿨멘토 기관 사유. 위닝은 null. */
  tenantReason: TenantBlockReason | null;
}
