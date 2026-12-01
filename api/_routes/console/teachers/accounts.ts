// GET /api/console/teachers/accounts?page=
//
// 교사 계정 목록(W16, 교 #126). 계정이 있는 교사만(미발급은 W14와 W16b), 학교 관리자 먼저, 이어서 학년과 반 순이다.
// 비밀번호는 보내지 않는다(화면은 가림 표시). passwordSet 은 임시 비밀번호 재발급 가능 여부(결정 16)에,
// lastLoginAt 은 Auth 의 last_sign_in_at 이다(W16 최근 로그인). sendStatus 는 마지막 계정 안내 알림톡 결과다(W16 알림톡 발송, 사 #120). createdAt 은 교사 행의 등록 시각(UTC)이다(W16 이름 칸).
// phoneLast4 는 재발급 안내 파일(교 #125)에 쓴다. 전화번호 전체는 싣지 않는다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import {
  accountsQuerySchema,
  type accountsResponseSchema,
} from "../../../../shared/console/teachers/accounts.js";
import {
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  paginate,
} from "../../../_lib/console/paging.js";
import { readIssueSendStatuses } from "../../../_lib/console/teacherAccounts.js";
import {
  compareClasses,
  type DirectoryTeacher,
  loadTeacherDirectory,
} from "../../../_lib/console/teacherDirectory.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

// 계정이 있으면 로그인 아이디도 있다(발급이 둘을 함께 붙인다). 둘 다 있는 교사만 싣는다.
function hasAccountWithLogin(
  t: DirectoryTeacher,
): t is DirectoryTeacher & { loginId: string } {
  return t.hasAccount && t.loginId !== null;
}

// 학급이 없으면 맨 뒤. 담당 학급 중 가장 앞선 학급으로 순서를 정한다.
function compareTeachers(a: DirectoryTeacher, b: DirectoryTeacher): number {
  if (a.role !== b.role) return a.role === "school_admin" ? -1 : 1;
  const [ca, cb] = [a.classes[0], b.classes[0]];
  if (ca && cb) return compareClasses(ca, cb);
  if (ca || cb) return ca ? -1 : 1;
  return a.name.localeCompare(b.name, "ko");
}

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "선생님 계정 목록을 불러오지 못했습니다.",
  logLabel: "[console/teachers/accounts]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersAccounts = consoleFactory
  .createApp()
  .get("/", guard, validate("query", accountsQuerySchema), async (c) => {
    const { page = 1, pageSize = PAGE_SIZE_DEFAULT } = c.req.valid("query");
    const { teachers } = await loadTeacherDirectory(
      c.var.supabaseAdmin,
      c.var.consoleActor.tenantId,
    );
    const accounts = teachers.filter(hasAccountWithLogin).sort(compareTeachers);
    const pageOfAccounts = paginate(accounts, {
      page,
      pageSize: Math.min(pageSize, PAGE_SIZE_MAX),
    });
    // 한 쪽(최대 50명)만 Auth 와 발송 기록에서 읽는다. 읽지 못한 로그인 시각은 null 이라 화면이 비워 둔다.
    const [lastLogins, sends] = await Promise.all([
      Promise.all(
        pageOfAccounts.items.map(async (t) => {
          if (!t.profileId) return null;
          const { data, error } =
            await c.var.supabaseAdmin.auth.admin.getUserById(t.profileId);
          return error ? null : (data.user?.last_sign_in_at ?? null);
        }),
      ),
      readIssueSendStatuses(
        c.var.supabaseAdmin,
        pageOfAccounts.items.map((t) => t.id),
      ),
    ]);
    const items = pageOfAccounts.items.map((t, i) => ({
      id: t.id,
      name: t.name,
      role: t.role,
      phoneLast4: t.phone.slice(-4),
      loginId: t.loginId,
      status: t.status,
      passwordSet: t.passwordSet,
      createdAt: new Date(t.createdAt).toISOString(),
      lastLoginAt: lastLogins[i] ?? null,
      sendStatus: sends.get(t.id) ?? null,
      classes: t.classes.map((cls) => ({
        id: cls.id,
        grade: cls.grade,
        groupId: cls.groupId,
        groupName: cls.groupName,
        name: cls.name,
        isPrimary: cls.isPrimary,
        activeStudents: cls.activeStudents,
      })),
    }));
    return c.json({
      ...pageOfAccounts,
      items,
    } satisfies z.output<typeof accountsResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
