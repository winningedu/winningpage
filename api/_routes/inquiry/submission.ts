// POST /api/inquiry/submission
// Authorization: Bearer <access_token>
//
// 심화탐구 보고서 작성본 저장 엔드포인트(명세 No.71, 72, 77, 78, 129, 개발계획 부록 A 3번). 요청, 응답 계약은 shared/inquiry/submission.ts 다.
//   요청  { sessionId, sections: SubmissionSections }   sections 키는 I~VIII, 빠진 절은 빈 문자열
//   응답 200 { submission: SubmissionView }
//
// 계약:
//   - 설계 리포트가 있는 열린 세션에서만 저장한다. 각 절은 20000자에서 자른다.
//   - 초안(is_draft)이 있으면 덮어쓰고 없으면 revision = 최대값 + 1 로 새 초안을 만든다.
//   - 글자 수(char_counts)는 서버가 다시 센다. 클라이언트가 보낸 값은 받지 않는다.
//
// 오류(problem): INVALID_BODY 400, NO_ENTITLEMENT 403, SESSION_NOT_FOUND 404,
//       SESSION_NOT_OPEN 409, STEP_ORDER 409.
//
// 요청 본문은 _lib/inquiry/requests.ts validateSubmissionBody 가 읽는다(오류 문구가 화면에 그대로 보인다).
// 판단은 _lib/inquiry/requests.ts, submission.ts, session.ts, views.ts 의 순수 함수로 검증한다.

import { z } from "zod";
import { INQUIRY_ERROR } from "../../../shared/inquiry/contract.js";
import type { SubmissionResponse } from "../../../shared/inquiry/submission.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import {
  inquiryProblem,
  noEntitlement,
  readInquiryAccess,
  sessionNotFound,
} from "../../_lib/inquiry/compose.js";
import {
  loadSession,
  touchSession,
  upsertDraftSubmission,
} from "../../_lib/inquiry/db.js";
import { validateSubmissionBody } from "../../_lib/inquiry/requests.js";
import { gateFor } from "../../_lib/inquiry/session.js";
import { countChars } from "../../_lib/inquiry/submission.js";
import { toSubmissionView } from "../../_lib/inquiry/views.js";

const GATE_MESSAGES = {
  SESSION_NOT_OPEN: "이미 닫힌 세션이에요.",
  SESSION_LOCKED: "이미 확정된 세션이에요.",
  STEP_ORDER: "설계 리포트를 먼저 만들어 주세요.",
} as const;

const guard = user({
  unhandledMessage: "작성본을 저장하지 못했습니다.",
  logLabel: "inquiry/submission",
  headers: { "Cache-Control": "no-store" },
});

export const submission = userFactory
  .createApp()
  .post("/", guard, validate("json", z.unknown()), async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;
    const parsed = validateSubmissionBody(c.req.valid("json"));
    if (!parsed.ok) {
      throw inquiryProblem(400, INQUIRY_ERROR.INVALID_BODY, parsed.reason);
    }
    const { sessionId, sections } = parsed.body;
    const access = await readInquiryAccess(db, userId);
    if (!access.allowed) throw noEntitlement(access.tenantReason);

    const session = await loadSession(db, userId, sessionId);
    if (!session) throw sessionNotFound();
    const gate = gateFor(
      {
        selectedTopicId: session.selected_topic_id,
        designReportId: session.design_report_id,
        latestEvaluationId: session.latest_evaluation_id,
        status: session.status,
      },
      "submission",
    );
    if (!gate.ok)
      throw inquiryProblem(409, gate.code, GATE_MESSAGES[gate.code]);

    const row = await upsertDraftSubmission(
      db,
      userId,
      sessionId,
      sections,
      countChars(sections),
    );
    await touchSession(db, userId, sessionId, new Date().toISOString());
    return c.json({
      submission: toSubmissionView(row),
    } satisfies SubmissionResponse);
  })
  .all("/", methodNotAllowed("POST"));
