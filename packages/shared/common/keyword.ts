import { z } from "zod";

// 6열에 초성 25자를 걸면 요청 URL 이 약 13 KB 이고 한도는 16 KB 다.
export const KEYWORD_MAX_LENGTH = 25;

// 코드 포인트로 세야 이모지가 반으로 갈리지 않는다.
export function cutKeyword(keyword: string): string {
  return [...keyword.normalize("NFC")].slice(0, KEYWORD_MAX_LENGTH).join("");
}

export const keywordParam = z.string().transform(cutKeyword).optional();
