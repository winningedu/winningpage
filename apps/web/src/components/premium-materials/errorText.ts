import { ApiError } from "@/lib/http/client";

/** 서버가 준 사유, 없으면 fallback. */
export const errorText = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.detail : fallback;
