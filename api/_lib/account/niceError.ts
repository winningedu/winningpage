// NICE 호출이 던진 오류에서 값을 읽는 도우미. 오류는 unknown 이라 좁혀서 읽는다.

/** Error 면 message, 아니면 빈 문자열. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

/** niceResultCode, integrityFailed 처럼 벤더 호출이 오류 객체에 덧붙인 값. 없으면 undefined. */
export function readErrorProp(error: unknown, key: string): unknown {
  if (typeof error !== "object" || error === null) return undefined;
  return Object.getOwnPropertyDescriptor(error, key)?.value;
}
