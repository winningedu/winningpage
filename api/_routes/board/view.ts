// POST /api/board/view: 게시판 조회수 +1. 계약은 packages/shared/board/rows.ts.
// RPC increment_board_view 는 service_role 만 실행하고(anon, authenticated EXECUTE 회수) 함수 안에서 활성 글만 올린다. 하루 1회 중복 방지는
// IP + 글 + 날짜라 보는 사람의 IP(getClientIp)를 x-forwarded-for 로 실은 클라이언트로 부른다. IP 를 못 얻으면 모든 방문이 한 버킷으로 묶이므로 400 으로 닫는다.
// 하루의 경계는 보는 사람의 시간대(X-Time-Zone)다. 시간대가 없으면 400.

import {
  boardViewBody,
  type boardViewResponse,
} from "@winning/shared/board/rows.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { createSupabaseViewerClient } from "#api/_lib/board/viewerClient.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

const guard = publicRoute({
  unhandledMessage: "조회수를 올리지 못했습니다.",
  logLabel: "board/view",
});

export const boardView = publicFactory
  .createApp()
  .post("/", guard, validate("json", boardViewBody), async (c) => {
    const { source, id } = c.req.valid("json");
    const timeZone = c.var.timeZone;
    if (!timeZone) throw new TimeZoneRequiredError();
    const ip = getClientIp({ headers: nodeHeaders(c) });
    if (!ip) {
      throw new ProblemError(
        400,
        "요청 IP 를 확인할 수 없습니다.",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }
    const { data, error } = await createSupabaseViewerClient({ ip }).rpc(
      "increment_board_view",
      {
        p_source: source,
        p_id: id,
        p_tz: timeZone,
      },
    );
    if (error) throw error;
    return c.json({ view_count: data ?? 0 } satisfies z.output<
      typeof boardViewResponse
    >);
  })
  .all("/", methodNotAllowed("POST"));
