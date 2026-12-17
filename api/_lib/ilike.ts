// ilike 검색어 처리. or() 필터용은 PostgREST 의 구문 문자( , ( ) " ), 와일드카드 별칭 *, 역슬래시를 지운다.
// 단독 .ilike() 용은 \ % _ 만 이스케이프한다. 앞뒤 공백 자르기와 빈 결과 처리는 부르는 쪽이 정한다.

function sanitize(input: string): string {
  return input.replace(/[,()*"\\]/g, "").replace(/[%_]/g, "\\$&");
}

/**
 * PostgREST or() 필터 문자열 안에 끼워 넣는 값. 결과에는 절을 늘리거나 닫는 문자가 없다.
 * qna 제목 검색은 단독 .ilike() 지만 구문 문자를 원래 지워 왔으므로 이 함수를 쓴다.
 */
export function escapeIlikeForOr(input: string): string {
  return sanitize(input);
}

/** .ilike() 에 단독으로 넘기는 패턴의 값. 괄호 같은 문자는 글자 그대로 찾는다. */
export function escapeIlikeValue(input: string): string {
  return input.replace(/[\\%_]/g, "\\$&");
}
