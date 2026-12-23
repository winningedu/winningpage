// DB 오류를 던질 때 코드만 담는다. Supabase 오류의 details, message 에는 글 본문이 실릴 수 있어 로그에 남기지 않는다.

export function qnaDbError(error: { code?: string | null }): Error {
  return new Error(`qna db ${error.code ?? "unknown"}`);
}
