// POST /api/inquiry/assets
// Authorization: Bearer <access_token>
//
// 심화탐구 출발 자산 저장 엔드포인트(명세 No.31, 36~43, 개발계획 부록 A 2번). 요청, 응답 계약은 shared/inquiry/assets.ts 다.
//   요청  { sessionId, items: AssetInput[], planItemId: string|null }
//         AssetInput = { kind:"record", activityRecordId }
//                    | { kind:"interview", answers, gaps }
//                    | { kind:"oneline", text }
//   응답 200 { assets: AssetView[], warnings: string[], planItemId }
//
// 계약:
//   - 기존 자산을 전부 지우고 items 순서(position 0 이 기본 출발 활동)대로 다시 넣는다.
//     빈 items 도 허용한다(활동 0건). 신뢰도는 자산 종류에서 서버가 정한다.
//   - warnings 는 NO_SUBJECT_ASSET, LINK_MATERIAL_LACKING 중 해당하는 코드다.
//   - planItemId 는 본인의 성장설계 심화탐구 과제(program deep, status pending)여야 한다.
//
// 오류(problem): INVALID_BODY 400 (자산 검증 실패면 extra assetCode, index), NO_ENTITLEMENT 403,
//       RECORD_NOT_FOUND 404, PLAN_ITEM_NOT_FOUND 404, SESSION_NOT_FOUND 404,
//       SESSION_NOT_OPEN 409, SESSION_LOCKED 409.
//
// 요청 본문은 _lib/inquiry/requests.ts validateAssetsBody 가 읽는다(오류 문구가 화면에 그대로 보인다).
// 판단은 _lib/inquiry/requests.ts, assets.ts, session.ts, views.ts 의 순수 함수로 검증한다.

import { z } from "zod";
import type { AssetsResponse } from "../../../shared/inquiry/assets.js";
import { INQUIRY_ERROR } from "../../../shared/inquiry/contract.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import {
  assetWarnings,
  validateAssetInputs,
} from "../../_lib/inquiry/assets.js";
import {
  inquiryProblem,
  noEntitlement,
  readInquiryAccess,
  sessionNotFound,
} from "../../_lib/inquiry/compose.js";
import {
  loadPlanItem,
  loadRecordsByIds,
  loadSession,
  replaceAssets,
  updatePlanItem,
} from "../../_lib/inquiry/db.js";
import {
  toAssetRows,
  validateAssetsBody,
} from "../../_lib/inquiry/requests.js";
import { gateFor } from "../../_lib/inquiry/session.js";
import { toAssetView, toRecordCandidate } from "../../_lib/inquiry/views.js";

const GATE_MESSAGES = {
  SESSION_NOT_OPEN: "이미 닫힌 세션이에요.",
  SESSION_LOCKED: "설계 리포트가 만들어진 뒤에는 출발 활동을 바꿀 수 없어요.",
  STEP_ORDER: "이전 단계를 먼저 끝내 주세요.",
} as const;

const guard = user({
  unhandledMessage: "출발 활동을 저장하지 못했습니다.",
  logLabel: "inquiry/assets",
  headers: { "Cache-Control": "no-store" },
});

export const assets = userFactory
  .createApp()
  .post("/", guard, validate("json", z.unknown()), async (c) => {
    const { supabaseAdmin: db, user: me } = c.var;
    const userId = me.id;
    const parsed = validateAssetsBody(c.req.valid("json"));
    if (!parsed.ok) {
      throw inquiryProblem(400, INQUIRY_ERROR.INVALID_BODY, parsed.reason);
    }
    const { sessionId, items, planItemId } = parsed.body;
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
      "assets",
    );
    if (!gate.ok)
      throw inquiryProblem(409, gate.code, GATE_MESSAGES[gate.code]);

    const validation = validateAssetInputs(items);
    if (!validation.ok) {
      throw inquiryProblem(
        400,
        INQUIRY_ERROR.INVALID_BODY,
        "출발 활동 입력이 올바르지 않아요.",
        { assetCode: validation.code, index: validation.index },
      );
    }

    const recordIds = items.flatMap((i) =>
      i.kind === "record" ? [i.activityRecordId] : [],
    );
    // 과제 읽기는 본문의 planItemId 만 쓰므로 기록 읽기와 함께 시작한다. 결과는 원래 순서(기록, 과제)대로 본다.
    const planItemRead = startEarly(
      planItemId === null
        ? Promise.resolve(null)
        : loadPlanItem(db, userId, planItemId),
    );
    const recordRows = await loadRecordsByIds(db, userId, recordIds);
    const usable = new Map(
      recordRows.filter((r) => r.status !== "planned").map((r) => [r.id, r]),
    );
    if (recordIds.some((id) => !usable.has(id))) {
      throw inquiryProblem(
        404,
        INQUIRY_ERROR.RECORD_NOT_FOUND,
        "활동 기록을 찾을 수 없어요.",
      );
    }

    if (planItemId !== null) {
      const item = await planItemRead;
      if (item?.program !== "deep" || item.status !== "pending") {
        throw inquiryProblem(
          404,
          INQUIRY_ERROR.PLAN_ITEM_NOT_FOUND,
          "과제를 찾을 수 없어요.",
        );
      }
    }

    const nowIso = new Date().toISOString();
    const saved = await replaceAssets(
      db,
      userId,
      sessionId,
      toAssetRows(items),
    );
    await updatePlanItem(db, userId, sessionId, planItemId, nowIso);

    const topicById = new Map([...usable.values()].map((r) => [r.id, r.topic]));
    return c.json({
      assets: saved.map((row) => toAssetView(row, topicById)),
      warnings: assetWarnings(
        items,
        [...usable.values()].map(toRecordCandidate),
        session.area,
      ),
      planItemId,
    } satisfies AssetsResponse);
  })
  .all("/", methodNotAllowed("POST"));
