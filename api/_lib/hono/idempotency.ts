// Idempotency-Key 미들웨어. 돈, 이용횟수, 쿠폰을 바꾸는 POST 에 인증 미들웨어 바로 뒤로 단다(소유자 결정 S3, 2026-11-24).
//
//   헤더가 없거나 255자를 넘으면 400 IDEMPOTENCY_KEY_REQUIRED.
//   키는 사용자(c.var.userId), 라우트(메서드와 경로), 키 세 값으로 하나다. fn_idempotency_claim 이 insert 충돌로 잡는다.
//   같은 키가 끝났으면 저장한 상태 코드와 본문을 그대로 돌려주고 핸들러를 부르지 않는다.
//   같은 키가 처리 중이면 409 IDEMPOTENCY_KEY_IN_FLIGHT, 같은 키에 다른 본문(SHA-256)이면 422 IDEMPOTENCY_KEY_MISMATCH.
//   2xx 응답만 저장한다. 4xx, 5xx, 예외로 끝나면 키를 풀어 고친 재시도와 같은 재시도를 막지 않는다.
//   저장은 24시간이다. 처리 중 행은 임대 시간이 지나면 죽은 요청으로 보고 새 요청이 다시 잡는다.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import {
  IDEMPOTENCY_KEY_HEADER,
  idempotencyKeySchema,
} from "../../../shared/http/idempotency.js";
import { ProblemError } from "./problem.js";

interface IdempotencyEnv {
  Variables: { userId: string | undefined; supabaseAdmin: SupabaseClient };
}

/** 처리 중 행의 임대 시간. Vercel 함수 최대 실행 시간(300초)보다 짧으면 살아 있는 요청을 다시 처리할 수 있다. */
export const IDEMPOTENCY_LEASE_SECONDS = 300;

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

const isSuccess = (status: number) => status >= 200 && status < 300;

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
      p_lease_seconds: IDEMPOTENCY_LEASE_SECONDS,
    });
    if (error) throw new Error(`fn_idempotency_claim 실패: ${error.message}`);
    const claim = claimSchema.parse(data);

    if (claim.state === "done") {
      return c.json(claim.body, claim.status as ContentfulStatusCode);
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

    const releaseKey = async () => {
      const { error: releaseError } = await db.rpc(
        "fn_idempotency_release",
        target,
      );
      if (releaseError) {
        console.error("fn_idempotency_release 실패:", releaseError);
      }
    };

    try {
      await next();
    } catch (thrown) {
      await releaseKey();
      throw thrown;
    }

    // 오류는 난 층에서 onError 가 응답으로 바꾸므로 여기서는 최종 상태 코드를 본다.
    if (!isSuccess(c.res.status)) {
      await releaseKey();
      return;
    }
    const text = await c.res.clone().text();
    const { error: completeError } = await db.rpc("fn_idempotency_complete", {
      ...target,
      p_status: c.res.status,
      p_body: text === "" ? null : JSON.parse(text),
    });
    // 저장에 실패해도 처리는 끝났으므로 응답은 그대로 보낸다. 행은 임대 시간까지 처리 중으로 남는다.
    if (completeError) {
      console.error("fn_idempotency_complete 실패:", completeError);
    }
  });
