// POST /api/console/school-year/rollover/preview  { toYear, text }
//
// 학년도 넘기기(W11 ③)의 미리보기. 붙여넣은 명단(탭 또는 쉼표, 이름, 기존 학년그룹, 그룹, 반, 번호, 새 학년그룹, 그룹,
// 반, 번호)을 현재 재학생과 맞춰 줄마다 결과를 돌려준다. 아무것도 쓰지 않는다. 학교 관리자와 본사 대행만.
// applyRows 는 화면이 그대로 POST /rollover 에 넘기는 줄이고, 이름은 서버에서 가려 준다(동명은 끝에 별표).
// 방식은 서버가 기관의 학년도와 달력으로 정한다(rosterModeOf). 넘기기 방식이면 toYear 는 기관의 다음 학년도
// (롤오버 RPC 가 한 해씩만 올린다), 학기 중 방식이면 기관의 학년도이고 몇 번이든 부를 수 있다.

import {
  MAX_ROWS,
  previewRequestSchema,
} from "../../../../../shared/console/school-year/rollover/preview.js";
import type { Tables } from "../../../../../src/types/database.types.js";
import {
  loadClassIndex,
  loadHomeroomClassIds,
  loadProfileNames,
  loadTenant,
  readAll,
} from "../../../../_lib/console/directory.js";
import {
  evaluateRolloverPreview,
  type PreviewStudent,
  parseRolloverText,
} from "../../../../_lib/console/rolloverPreview.js";
import { rosterModeOf } from "../../../../_lib/console/schoolYear.js";
import { consoleAuth } from "../../../../_lib/hono/console.js";
import { consoleFactory } from "../../../../_lib/hono/factory.js";
import {
  methodNotAllowed,
  ProblemError,
} from "../../../../_lib/hono/problem.js";
import { validate } from "../../../../_lib/hono/validate.js";

const guard = consoleAuth({
  // 데이터를 바꾸지 않는 POST 라 읽기 전용 대행에서도 연다(결정 116).
  allowReadOnlyProxy: true,
  consoleRole: "schoolAdmin",
  unhandledMessage: "미리보기를 만들지 못했습니다.",
  logLabel: "[console/school-year/rollover/preview]",
  headers: { "Cache-Control": "no-store" },
});

// 화면이 읽는 문구와 code 는 예전 그대로다(학년도가 그 사이 넘어갔을 때 이 토스트가 뜬다).
const badRequest = () =>
  new ProblemError(400, "입력 값을 확인해 주세요.", "BAD_REQUEST");

export const schoolYearRolloverPreview = consoleFactory
  .createApp()
  .post("/", guard, validate("json", previewRequestSchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;

    const { toYear, text } = c.req.valid("json");
    const lines = parseRolloverText(text);
    if (lines.length === 0 || lines.length > MAX_ROWS) throw badRequest();

    const { schoolYear, timeZone, orgType } = await loadTenant(
      admin,
      actor.tenantId,
    );
    const { mode, toYear: expectedYear } = rosterModeOf(schoolYear, timeZone);
    if (toYear !== expectedYear) throw badRequest();

    const [enrollments, classes, groups, homerooms] = await Promise.all([
      readAll<
        Pick<
          Tables<"student_enrollments">,
          "student_id" | "grade" | "class_id" | "number" | "version"
        >
      >(
        admin,
        "student_enrollments",
        "student_id, grade, class_id, number, version",
        (q) =>
          q
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .eq("status", "active"),
      ),
      loadClassIndex(admin, actor.tenantId),
      readAll<Pick<Tables<"class_groups">, "id" | "name" | "deleted_at">>(
        admin,
        "class_groups",
        "id, name, deleted_at",
        (q) => q.eq("tenant_id", actor.tenantId),
      ),
      loadHomeroomClassIds(admin, actor.tenantId),
    ]);
    const names = await loadProfileNames(
      admin,
      enrollments.map((e) => e.student_id),
    );

    const students: PreviewStudent[] = enrollments.map((e) => {
      const cls = e.class_id ? classes.get(e.class_id) : undefined;
      return {
        studentId: e.student_id,
        name: names.get(e.student_id) ?? "",
        grade: e.grade,
        groupName: cls?.groupName ?? null,
        className: cls?.name ?? null,
        number: e.number,
        version: e.version,
        ...(cls?.grade === null && { mixedClass: true }),
      };
    });
    const homeroomClasses = new Set(
      [...classes.values()]
        .filter((cls) => cls.schoolYear === toYear && homerooms.has(cls.id))
        .map((cls) => `${cls.grade ?? ""}|${cls.groupId ?? ""}|${cls.name}`),
    );
    const keyOf = (cls: { groupId: string | null; name: string }) =>
      `${cls.groupId ?? ""}|${cls.name.toLowerCase()}`;
    // 새 학년도에 이미 있는 학년 학급. 같은 그룹과 이름의 다학년 학급은 만들 수 없어(DB 가 막는다) 다학년 줄은 확인 대상이다.
    const gradedClasses = new Set(
      [...classes.values()]
        .filter((cls) => cls.schoolYear === toYear && cls.grade !== null)
        .map(keyOf),
    );
    // 이미 다학년인 학급(학년 없음): 새 학년도 것과, 올해 것은 같은 이름의 학년 학급이 새 학년도에 없을 때만 넣는다.
    // 넘기기에서 같은 그룹과 반 이름을 가리키는 줄은 실제 새 학년을 적었어도 다학년 학급 하나로 이어진다.
    const mixedClasses = new Set(
      [...classes.values()]
        .filter(
          (cls) =>
            cls.grade === null &&
            (cls.schoolYear === toYear ||
              (cls.schoolYear === schoolYear &&
                !gradedClasses.has(keyOf(cls)))),
        )
        .map(keyOf),
    );

    return c.json(
      evaluateRolloverPreview({
        mode,
        lines,
        students,
        orgType,
        graduatingGrades: orgType === "학교" ? ["중3", "고3"] : ["고3"],
        groups: new Map(
          groups
            .filter((g) => g.deleted_at === null)
            .map((g) => [g.name.toLowerCase(), { id: g.id, name: g.name }]),
        ),
        homeroomClasses,
        mixedClasses,
        gradedClasses,
      }),
    );
  })
  .all("/", methodNotAllowed("POST"));
