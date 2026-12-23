// 관리자 목록의 서버 쪽 나눔 크기.

import { z } from "zod";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

// 7자리로 막아야 쪽 크기 100을 곱해도 PostgreSQL int 안에 있다.
const PAGE_PATTERN = /^[1-9]\d{0,6}$/;

export function parsePage(raw: string | null): number {
  return raw && PAGE_PATTERN.test(raw) ? Number(raw) : 1;
}

export const pageParam = z
  .string()
  .regex(PAGE_PATTERN)
  .transform(Number)
  .default(1);
