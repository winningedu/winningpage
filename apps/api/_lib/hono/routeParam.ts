/**
 * 경로 파라미터 값이 잘못됐을 때(예: 모르는 섹션 키) 던진다. 권한 키 함수나 핸들러에서 던지면
 * zod 검증 실패와 같은 400 VALIDATION_FAILED 로 응답한다(권한 판정보다 먼저 막는다).
 */
export class RouteParamError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(message);
    this.name = "RouteParamError";
    this.path = path;
  }
}
