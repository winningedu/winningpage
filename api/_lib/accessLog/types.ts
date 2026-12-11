/** 권한 변경 라우트가 감사 행에 더하는 값. 라우트가 허용 필드만 골라 넣는다. */
export interface AuditDetail {
  /** 서버가 정한 대상 id. 있으면 경로 값보다 먼저 쓴다. */
  targetId?: string;
  reason?: string;
  /** 쓰기 전에 읽은 값. 응답 상태와 상관없이 싣는다. */
  before?: Record<string, unknown>;
  /** 저장한 값. 2xx 응답에만 싣는다. */
  after?: Record<string, unknown>;
  /** 대상의 그때 이름(권한 묶음은 묶음 이름, 관리자는 이메일과 이름). */
  target?: string | { email: string | null; name: string | null };
}
