// Idempotency-Key 미들웨어. 돈, 이용횟수, 쿠폰을 바꾸는 POST 에 인증 미들웨어 바로 뒤로 단다(소유자 결정 S3, 2026-11-24).
//
//   헤더가 없거나 255자를 넘으면 400 IDEMPOTENCY_KEY_REQUIRED.
//   키는 사용자(c.var.userId), 라우트(메서드와 경로), 키 세 값으로 하나다. fn_idempotency_claim 이 insert 충돌로 잡는다.
//   같은 키가 끝났으면 저장한 상태 코드와 본문을 그대로 돌려주고 핸들러를 부르지 않는다.
//   같은 키가 처리 중이면 409 IDEMPOTENCY_KEY_IN_FLIGHT, 같은 키에 다른 본문(SHA-256)이면 422 IDEMPOTENCY_KEY_MISMATCH.
//   2xx 와 5xx(핸들러 예외 포함, onError 가 만든 problem)를 끝난 결과로 저장한다. 5xx 는 쓰기 뒤에 났을 수 있어 같은 키로 다시 처리하지 않는다.
//   4xx 로 끝나면 쓰기 전 거절이라 키를 풀어 고친 재시도를 막지 않는다. 재생한 응답은 c.var.idempotentReplay 가 true 다(관리자 감사 행 meta.replay).
//   저장은 24시간이다. 처리 중 행은 누구도 가로채지 않아 24시간까지 같은 키는 409 다(닫힌 쪽으로 실패). 관리자는 상태를 확인하고 새 키로 다시 한다.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  IDEMPOTENCY_KEY_HEADER,
  idempotencyKeySchema,
} from "@winning/shared/http/idempotency.js";
import { PROBLEM_CONTENT_TYPE } from "@winning/shared/http/problem.js";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { ProblemError } from "#api/_lib/hono/problem.js";

interface IdempotencyEnv {
  Variables: {
    userId: string | undefined;
    supabaseAdmin: SupabaseClient;
    idempotentReplay: boolean | undefined;
  };
}

const claimSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("claimed") }),
  z.object({ state: z.literal("in_flight") }),
  z.object({ state: z.literal("mismatch") }),
  z.object({
    state: z.literal("done"),
    status: z.number().int(),
    body: z.unknown(),
  }),
]);

// 핸들러가 이미 썼으므로 저장할 본문을 만들다 던지지 않는다. JSON 이 아니면 본문 없이(null) 상태 코드만 저장한다.
const parseStoredBody = (text: string): unknown => {
  if (text === "") return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export const idempotency = () =>
  createMiddleware<IdempotencyEnv>(async (c, next) => {
    const parsedKey = idempotencyKeySchema.safeParse(
      c.req.header(IDEMPOTENCY_KEY_HEADER),
    );
    if (!parsedKey.success) {
      throw new ProblemError(
        400,
        "Idempotency-Key 헤더가 필요해요.",
        PROBLEM_CODE.IDEMPOTENCY_KEY_REQUIRED,
      );
    }
    const userId = c.var.userId;
    if (!userId)
      throw new Error("idempotency: 인증 미들웨어 뒤에 달아야 한다.");

    const db = c.var.supabaseAdmin;
    const target = {
      p_user: userId,
      p_route: `${c.req.method} ${c.req.path}`,
      p_key: parsedKey.data,
    };
    const { data, error } = await db.rpc("fn_idempotency_claim", {
      ...target,
      p_hash: createHash("sha256")
        .update(await c.req.text())
        .digest("hex"),
    });
    if (error) throw new Error(`fn_idempotency_claim 실패: ${error.message}`);
    const claim = claimSchema.parse(data);

    if (claim.state === "done") {
      c.set("idempotentReplay", true);
      return c.body(
        JSON.stringify(claim.body),
        claim.status as ContentfulStatusCode,
        {
          "Content-Type":
            claim.status >= 500 ? PROBLEM_CONTENT_TYPE : "application/json",
        },
      );
    }
    if (claim.state === "in_flight") {
      throw new ProblemError(
        409,
        "같은 요청을 처리하고 있어요. 잠시 뒤 다시 확인해 주세요.",
        PROBLEM_CODE.IDEMPOTENCY_KEY_IN_FLIGHT,
      );
    }
    if (claim.state === "mismatch") {
      throw new ProblemError(
        422,
        "같은 요청 키로 다른 내용을 보냈어요.",
        PROBLEM_CODE.IDEMPOTENCY_KEY_MISMATCH,
      );
    }

    // 핸들러가 던진 오류는 Hono 가 그 층에서 onError(handleError)로 problem 응답을 만든 뒤 돌아오므로 여기서는 최종 응답만 본다.
    await next();

    const status = c.res.status;
    // 4xx 는 검증, 충돌처럼 쓰기 전에 거절한 결과라 키를 풀어 고친 재시도를 받는다.
    if (status >= 400 && status < 500) {
      const { error: releaseError } = await db.rpc(
        "fn_idempotency_release",
        target,
      );
      if (releaseError) {
        console.error("fn_idempotency_release 실패:", releaseError);
      }
      return;
    }
    // 2xx 와 5xx 는 끝난 결과로 저장한다. 5xx 는 쓰기 뒤에 났을 수 있어 같은 키로 다시 처리하지 않는다.
    const body = parseStoredBody(await c.res.clone().text());
    const complete = () =>
      db.rpc("fn_idempotency_complete", {
        ...target,
        p_status: status,
        p_body: body,
      });
    const { error: firstError } = await complete();
    if (!firstError) return;
    const { error: secondError } = await complete();
    // 두 번 다 실패해도 처리는 끝났으므로 응답은 그대로 보낸다. 행은 24시간까지 처리 중으로 남아 같은 키는 409 다.
    if (secondError) {
      console.error("fn_idempotency_complete 실패:", firstError, secondError);
    }
  });
