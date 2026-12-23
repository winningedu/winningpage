// GET 과 POST 를 함께 받는 파일은 validate() 의 body, query 검증을 쓸 수 없다(검증은 모든 메서드에 걸린다).
// 그런 라우트가 핸들러 안에서 부르는 검증이다. 실패 바디는 validate() 의 검증 실패와 같은 모양(400 VALIDATION_FAILED, errors)이다.

import type { VercelResponse } from "@vercel/node";
import { zodIssuesToErrors } from "@winning/shared/http/problem.js";
import type { z } from "zod";
import { sendError } from "#api/_lib/httpResponse.js";

/** 통과하면 파싱된 값, 실패하면 400 을 보내고 null. */
export function parseInput<T extends z.ZodType>(
  res: VercelResponse,
  schema: T,
  input: unknown,
): z.output<T> | null {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  sendError(
    res,
    "problem",
    400,
    "요청 값이 올바르지 않아요.",
    "VALIDATION_FAILED",
    { errors: zodIssuesToErrors(parsed.error.issues) },
  );
  return null;
}
