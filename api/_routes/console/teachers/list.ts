// GET /api/console/teachers/list?grade=&groupId=&page=
//
// 교사 목록(W14). 한 줄이 학급 하나이고 같은 선생님은 같은 아이디로 여러 줄에 나온다(교 #222).
// 담임이 없는 학급은 teacher 가 null("(미등록)"), 학급이 없는 담임은 classId 가 null 인 한 줄이다.
// teachers 는 W14e 선택 삭제와 조건 일괄 삭제 후보(학교 관리자 포함, 재학생 수와 담당 학급)다. 쪽에 걸리지 않는다.
// 권한: 학교 관리자 또는 본사 대행. 선생님 이름은 가리지 않는다(교사 정보 관리 화면).

import type { z } from "zod";
import {
  type accountStatusSchema,
  listQuerySchema,
  type listResponseSchema,
  type RosterRow,
} from "../../../../shared/console/teachers/list.js";
import { gradeFilterMatches } from "../../../_lib/console/enrollmentInput.js";
import {
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  paginate,
} from "../../../_lib/console/paging.js";
import { loadTeacherDirectory } from "../../../_lib/console/teacherDirectory.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

type AccountStatus = z.output<typeof accountStatusSchema>;

function accountStatusOf(t: {
  hasAccount: boolean;
  status: "active" | "inactive";
}): AccountStatus {
  if (!t.hasAccount) return "unissued";
  return t.status;
}

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "선생님 목록을 불러오지 못했습니다.",
  logLabel: "[console/teachers/list]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersList = consoleFactory
  .createApp()
  .get("/", guard, validate("query", listQuerySchema), async (c) => {
    const {
      grade,
      groupId,
      page = 1,
      pageSize = PAGE_SIZE_DEFAULT,
    } = c.req.valid("query");

    const directory = await loadTeacherDirectory(
      c.var.supabaseAdmin,
      c.var.consoleActor.tenantId,
    );
    const rows = directory.classes
      .filter(
        (cls) =>
          gradeFilterMatches(grade, cls.grade, cls.grade) &&
          (!groupId || cls.groupId === groupId),
      )
      .map((cls): RosterRow => {
        const holder = directory.holderByClassId.get(cls.id) ?? null;
        return {
          classId: cls.id,
          grade: cls.grade,
          groupName: cls.groupName,
          className: cls.name,
          activeStudents: cls.activeStudents,
          teacher: holder && { id: holder.id, name: holder.name },
          loginId: holder?.loginId ?? null,
          accountStatus: holder ? accountStatusOf(holder) : null,
          classCount: holder?.classes.length ?? 0,
        };
      });
    // 학급이 없는 담임은 학년이나 그룹으로 거를 때는 빼고 전체 목록의 끝에 둔다.
    if (!grade && !groupId) {
      for (const t of directory.teachers) {
        if (t.role !== "homeroom" || t.classes.length > 0) continue;
        rows.push({
          classId: null,
          grade: null,
          groupName: null,
          className: null,
          activeStudents: 0,
          teacher: { id: t.id, name: t.name },
          loginId: t.loginId,
          accountStatus: accountStatusOf(t),
          classCount: 0,
        });
      }
    }

    return c.json({
      ...paginate(rows, { page, pageSize: Math.min(pageSize, PAGE_SIZE_MAX) }),
      teachers: directory.teachers.map((t) => ({
        id: t.id,
        name: t.name,
        role: t.role,
        status: t.status,
        hasAccount: t.hasAccount,
        activeStudents: t.classes.reduce(
          (sum, cls) => sum + cls.activeStudents,
          0,
        ),
        classes: t.classes.map((cls) => ({
          grade: cls.grade,
          groupId: cls.groupId,
          groupName: cls.groupName,
          name: cls.name,
        })),
      })),
    } satisfies z.output<typeof listResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
