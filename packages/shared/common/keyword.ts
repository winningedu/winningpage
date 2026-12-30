import { z } from "zod";

// 요청 URL 한도는 약 25,300자다(2026-12-24 dev 실측). 6열에 겹자음 25자를 걸면 넘어서 keywordOr 가 더 줄인다.
const KEYWORD_MAX_LENGTH = 25;

// 코드 포인트로 세야 이모지가 반으로 갈리지 않는다.
export function cutKeyword(keyword: string): string {
  return [...keyword.normalize("NFC")].slice(0, KEYWORD_MAX_LENGTH).join("");
}

export const keywordParam = z.string().transform(cutKeyword).optional();
