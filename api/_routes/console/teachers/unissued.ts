// GET /api/console/teachers/unissued
//
// 계정이 아직 없는 담임 목록(W16b 담임교사용 선택지, 교 #129). 학교 관리자 계정은 이름과 전화번호를
// 넣어 따로 발급하므로 담임만 싣는다. 전화번호는 뒷 네 자리만 보내 같은 이름을 가려 보게 한다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import type { unissuedResponseSchema } from "../../../../shared/console/teachers/unissued.js";
import { loadTeacherDirectory } from "../../../_lib/console/teacherDirectory.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "계정이 없는 선생님을 불러오지 못했습니다.",
  logLabel: "[console/teachers/unissued]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersUnissued = consoleFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { teachers } = await loadTeacherDirectory(
      c.var.supabaseAdmin,
      c.var.consoleActor.tenantId,
    );
    const items = teachers
      .filter((t) => t.role === "homeroom" && !t.hasAccount)
      .sort((a, b) => a.name.localeCompare(b.name, "ko"))
      .map((t) => ({
        id: t.id,
        name: t.name,
        phoneLast4: t.phone.slice(-4),
        classes: t.classes.map((cls) => ({
          grade: cls.grade,
          groupName: cls.groupName,
          name: cls.name,
        })),
      }));
    return c.json({ items } satisfies z.output<typeof unissuedResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
