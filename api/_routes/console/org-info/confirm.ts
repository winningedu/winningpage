// POST /api/console/org-info/confirm
//
// 내정보관리 최종확인(W17, 교 #230, #231). info_confirmed_at 을 한 번만 기록하고, 이후 기관 정보는
// 학교 관리자에게 조회 전용이다. 이미 확정됐는지는 UPDATE 조건(info_confirmed_at is null)으로 판정해
// 동시에 두 번 눌러도 한 번만 기록된다. 확정 시각과 등록자는 감사 로그에 남는다.
// 확정은 관리자가 검토한 내용에만 건다. 요청은 화면이 그린 기관 id(tenantId)와 마지막으로 본 갱신 시각(updatedAt,
// org-info GET, PATCH 가 돌려준 tenants.updated_at)을 싣고, 시각이 UPDATE 조건에 들어가 그 사이 본사 대행이 고친
// 값은 확정되지 않는다(409 INFO_CHANGED). 기관 id 가 세션 기관과 다르면 409 SESSION_CHANGED.
// 권한: 학교 관리자만(본사 대행은 본사 화면에서 고친다).

import type { z } from "zod";
import { CONSOLE_ERROR } from "../../../../shared/console/contract.js";
import {
  orgInfoConfirmRequestSchema,
  type orgInfoConfirmResponseSchema,
} from "../../../../shared/console/org-info/confirm.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { RpcError } from "../../../_lib/console/teacherAccounts.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const ORG_INFO_RESOURCE_KEY = "console.org-info";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "최종확인을 처리하지 못했습니다.",
  logLabel: "[console/org-info/confirm]",
  headers: { "Cache-Control": "no-store" },
});

export const orgInfoConfirm = consoleFactory
  .createApp()
  .post(
    "/",
    guard,
    validate("json", orgInfoConfirmRequestSchema),
    async (c) => {
      const actor = c.var.consoleActor;
      if (actor.kind !== "school_admin") {
        throw new ProblemError(
          403,
          "기관 정보는 본사 관리자 화면에서 변경합니다.",
          PROBLEM_CODE.FORBIDDEN,
        );
      }
      const { tenantId, updatedAt } = c.req.valid("json");
      if (tenantId !== actor.tenantId) {
        throw new ProblemError(
          409,
          "기관이 바뀌었어요. 화면을 새로 고친 뒤 다시 시도해 주세요.",
          CONSOLE_ERROR.SESSION_CHANGED,
        );
      }
      const admin = c.var.supabaseAdmin;

      const confirmedAt = new Date().toISOString();
      const { data, error } = await admin
        .from("tenants")
        .update({ info_confirmed_at: confirmedAt })
        .eq("id", actor.tenantId)
        .is("info_confirmed_at", null)
        .eq("updated_at", updatedAt)
        .select("id");
      if (error) throw new RpcError("tenants org info confirm", error.code);
      if (!data || data.length === 0) {
        // 이미 확정됐는지, 검토한 뒤 값이 바뀌었는지를 가른다.
        const { data: current, error: readError } = await admin
          .from("tenants")
          .select("info_confirmed_at")
          .eq("id", actor.tenantId)
          .maybeSingle();
        if (readError || !current) {
          throw new RpcError("tenants org info read", readError?.code);
        }
        if (!current.info_confirmed_at) {
          throw new ProblemError(
            409,
            "그사이 기관 정보가 바뀌었어요. 내용을 다시 확인해 주세요.",
            CONSOLE_ERROR.INFO_CHANGED,
          );
        }
        throw new ProblemError(
          409,
          "이미 최종확인이 끝났습니다.",
          CONSOLE_ERROR.ALREADY_CONFIRMED,
        );
      }

      await writeConsoleAuditLog(
        {
          supabaseAdmin: admin,
          userId: c.var.user.id,
          user: c.var.user,
          console: actor,
        },
        {
          action: "settings_change",
          resourceKey: ORG_INFO_RESOURCE_KEY,
          targetId: actor.tenantId,
          meta: { step: "confirm" },
        },
      );
      return c.json({ infoConfirmedAt: confirmedAt } satisfies z.output<
        typeof orgInfoConfirmResponseSchema
      >);
    },
  )
  .all("/", methodNotAllowed("POST"));
