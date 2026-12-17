// ilike 검색어 처리. 지우는 문자는 PostgREST or() 의 구문 문자( , ( ) " ), 와일드카드 별칭 *,
// ilike 의 기본 이스케이프 문자인 역슬래시다. 남은 % 와 _ 는 글자 그대로 찾도록 이스케이프한다.
// 앞뒤 공백 자르기와 빈 결과 처리는 부르는 쪽이 정한다.

function sanitize(input: string): string {
  return input.replace(/[,()*"\\]/g, "").replace(/[%_]/g, "\\$&");
}

/** PostgREST or() 필터 문자열 안에 끼워 넣는 값. 결과에는 절을 늘리거나 닫는 문자가 없다. */
export function escapeIlikeForOr(input: string): string {
  return sanitize(input);
}

/** .ilike() 에 단독으로 넘기는 패턴의 값. */
export function escapeIlikeValue(input: string): string {
  return sanitize(input);
}
