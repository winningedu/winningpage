// PATCH /api/console/classes/capacity  { items: [{ classId, capacity: 1~32767 | null }] }
//
// W7 정원 입력(사 #150). 학교 관리자와 본사 대행만. 현재 학년도 학급의 정원을 절대값으로 정한다(null 은 비움).
// 값이 같은 학급은 쓰지 않아 같은 요청을 다시 보내도 결과가 같다. 학급 하나라도 범위 밖이면 아무것도 쓰지 않고 404.
// 학급별 update 는 따로 커밋되므로 중간에 실패하면 일부만 반영될 수 있다. 그때는 저장된 학급의 접근 로그를 남긴 뒤 오류를 돌려주고(결정 67),
// 절대값이라 같은 요청을 다시 보내 마무리한다. 접근 로그는 변경 뒤에 쓴다(결정 18).

import type { z } from "zod";
import {
  capacityRequestSchema,
  type capacityResponseSchema,
} from "../../../../shared/console/classes/capacity.js";
import type { Tables } from "../../../../src/types/database.types.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import { loadTenant, readAll } from "../../../_lib/console/directory.js";
import { outOfScope } from "../../../_lib/console/scope.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "정원을 저장하지 못했습니다.",
  logLabel: "[console/classes/capacity]",
  headers: { "Cache-Control": "no-store" },
});

export const classesCapacity = consoleFactory
  .createApp()
  .patch("/", guard, validate("json", capacityRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { items } = c.req.valid("json");

    const { schoolYear } = await loadTenant(admin, actor.tenantId);
    const current = new Map(
      (
        await readAll<Pick<Tables<"classes">, "id" | "capacity">>(
          admin,
          "classes",
          "id, capacity",
          (q) =>
            q.eq("tenant_id", actor.tenantId).eq("school_year", schoolYear),
        )
      ).map((cls) => [cls.id, cls.capacity]),
    );
    if (items.some((i) => !current.has(i.classId))) throw outOfScope();

    const changed = items.filter((i) => current.get(i.classId) !== i.capacity);
    const saved: typeof items = [];
    let failure: Error | null = null;
    for (const item of changed) {
      const { error } = await admin
        .from("classes")
        .update({ capacity: item.capacity })
        .eq("id", item.classId)
        .eq("tenant_id", actor.tenantId);
      if (error) {
        failure = new Error("class capacity update failed");
        break;
      }
      saved.push(item);
    }
    // 일부만 저장돼도 저장된 학급은 기록을 남긴 뒤 오류를 돌려준다(결정 67). 다시 보내면 나머지가 들어간다.
    if (saved.length > 0) {
      await writeConsoleAuditLog(
        { ...c.var, console: actor },
        {
          action: "update",
          resourceKey: "classCapacity",
          rowCount: saved.length,
          meta: { items: saved },
        },
      );
    }
    if (failure) throw failure;
    return c.json({ updated: saved.length } satisfies z.output<
      typeof capacityResponseSchema
    >);
  })
  .all("/", methodNotAllowed("PATCH"));
