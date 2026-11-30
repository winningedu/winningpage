// GET, PATCH /api/console/org-info
//
// 내정보관리(W17, 교 #230, #231). 기관 정보를 읽고, 최종확인 전까지 학교 관리자가 입력 항목을 고친다.
// 소속코드는 읽기 전용이라 PATCH 에서 받지 않는다(알 수 없는 항목은 400).
// 최종확인(org-info/confirm) 뒤에는 조회만 되고(본사 대행도 같다) 변경은 본사 화면에서 한다. 확정 여부는 UPDATE 조건
// (info_confirmed_at is null)으로 판정해, 확정과 동시에 들어온 저장이 확정 뒤에 덮어쓰지 못한다.
// 저장 요청은 화면이 그린 기관 id(tenantId)를 싣는다. 쓸 기관은 항상 세션의 actor 이고, 이 값은 다른 탭에서
// 기관을 바꾼 세션에 옛 화면의 값이 덮어쓰지 않게 하는 의도 확인일 뿐이다(다르면 409 SESSION_CHANGED).
// 권한: 조회와 저장 모두 학교 관리자와 본사 대행(담임은 guard 가 막는다). 기관은 항상 세션의 actor 에서 온다.

import type { z } from "zod";
import { CONSOLE_ERROR } from "../../../shared/console/contract.js";
import {
  orgInfoPatchRequestSchema,
  type orgInfoPatchResponseSchema,
  type orgInfoResponseSchema,
} from "../../../shared/console/org-info.js";
import { writeConsoleAuditLog } from "../../_lib/console/audit.js";
import { RpcError } from "../../_lib/console/teacherAccounts.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

const ORG_INFO_RESOURCE_KEY = "console.org-info";

// 요청 필드와 tenants 컬럼.
const COLUMNS = {
  name: "name",
  address: "address",
  mainPhone: "main_phone",
  contactPhone: "contact_phone",
  contactMobile: "contact_mobile",
  homepage: "homepage",
  contactEmail: "contact_email",
} as const;

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "기관 정보를 처리하지 못했습니다.",
  logLabel: "[console/org-info]",
  headers: { "Cache-Control": "no-store" },
});

export const orgInfo = consoleFactory
  .createApp()
  .get("/", guard, async (c) => {
    const actor = c.var.consoleActor;
    const { data, error } = await c.var.supabaseAdmin
      .from("tenants")
      .select(
        "code, name, address, main_phone, contact_phone, contact_mobile, homepage, contact_email, info_confirmed_at, updated_at",
      )
      .eq("id", actor.tenantId)
      .maybeSingle();
    if (error || !data) throw new RpcError("tenant read", error?.code);
    return c.json({
      tenantId: actor.tenantId,
      updatedAt: data.updated_at,
      code: data.code,
      name: data.name,
      address: data.address,
      mainPhone: data.main_phone,
      contactPhone: data.contact_phone,
      contactMobile: data.contact_mobile,
      homepage: data.homepage,
      contactEmail: data.contact_email,
      infoConfirmedAt: data.info_confirmed_at,
    } satisfies z.output<typeof orgInfoResponseSchema>);
  })
  .patch("/", guard, validate("json", orgInfoPatchRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { tenantId, ...fields } = c.req.valid("json");

    if (tenantId !== actor.tenantId) {
      throw new ProblemError(
        409,
        "기관이 바뀌었어요. 화면을 새로 고친 뒤 다시 시도해 주세요.",
        CONSOLE_ERROR.SESSION_CHANGED,
      );
    }

    const values: Record<string, string | null> = {};
    for (const key of Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]) {
      const value = fields[key];
      if (value !== undefined) values[COLUMNS[key]] = value;
    }

    const { data, error } = await admin
      .from("tenants")
      .update(values)
      .eq("id", actor.tenantId)
      .is("info_confirmed_at", null)
      .select("id, updated_at");
    if (error) throw new RpcError("tenants org info update", error.code);
    const updated = data?.[0];
    if (!updated) {
      throw new ProblemError(
        409,
        "최종확인이 끝난 기관 정보는 고칠 수 없습니다.",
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
        meta: { step: "save", fields: Object.keys(values) },
      },
    );
    return c.json({ updatedAt: updated.updated_at } satisfies z.output<
      typeof orgInfoPatchResponseSchema
    >);
  })
  .all("/", methodNotAllowed("GET", "PATCH"));
