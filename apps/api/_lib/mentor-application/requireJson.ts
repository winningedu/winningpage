// 멘토 지원서 라우트 둘의 공통 앞단. JSON 이 아니거나 너무 큰 본문은 본문을 읽기 전에 돌려보낸다.

import { MENTOR_APPLY_ERROR } from "@winning/shared/apply/mentor-apply.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

export const requireJson = (maxBytes?: number) =>
  publicFactory.createMiddleware(async (c, next) => {
    const contentType = String(c.req.header("content-type") || "");

    if (!contentType.includes("application/json")) {
      throw new ProblemError(
        415,
        "application/json 으로 보내 주세요.",
        MENTOR_APPLY_ERROR.INVALID_CONTENT_TYPE,
      );
    }

    // 본문을 실제로 펼치기 전에 헤더로 먼저 거른다.
    if (maxBytes !== undefined) {
      const contentLength = Number(c.req.header("content-length") || 0);

      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new ProblemError(
          413,
          "요청 크기가 너무 큽니다.",
          MENTOR_APPLY_ERROR.PAYLOAD_TOO_LARGE,
        );
      }
    }

    await next();
  });
