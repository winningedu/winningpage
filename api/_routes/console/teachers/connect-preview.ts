// GET /api/console/teachers/connect-preview?name=&grade=&groupId=&className=&number=
//
// 학생 가입 연결 미리보기(W14, 교 #119, 결정 6). 학생 한 명의 이름, 학년, 그룹, 반, 번호로 가입 결과를 시험한다.
// 결과 세 가지: already_signed_up(같은 반에 같은 이름), number_taken(그 번호를 다른 학생이 씀, 가린 이름을 함께),
// ok(정상 연결). 가입 화면에 없는 학급이면 no_class. 담임 이름을 함께 준다. 읽기만 한다.
// 권한: 학교 관리자 또는 본사 대행. 다른 학생 이름은 스쿨멘토에서는 가려서, 위닝에서는 실명으로 보낸다(결정 8, 30).

import type { z } from "zod";
import {
  connectPreviewQuerySchema,
  type connectPreviewResponseSchema,
} from "../../../../shared/console/teachers/connect-preview.js";
import type { Tables } from "../../../../src/types/database.types.js";
import { normalizeClassName } from "../../../_lib/console/className.js";
import {
  loadHomeroomName,
  loadProfileNames,
  loadTenant,
  readAll,
} from "../../../_lib/console/directory.js";
import {
  consoleMaskName,
  consoleNamesMasked,
} from "../../../_lib/console/maskName.js";
import { badRequest } from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

type PreviewClass = Pick<
  Tables<"classes">,
  "id" | "grade" | "group_id" | "name"
>;
type PreviewEnrollment = Pick<
  Tables<"student_enrollments">,
  "student_id" | "number"
>;

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "연결 미리보기를 만들지 못했습니다.",
  logLabel: "[console/teachers/connect-preview]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersConnectPreview = consoleFactory
  .createApp()
  .get("/", guard, validate("query", connectPreviewQuerySchema), async (c) => {
    const query = c.req.valid("query");
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;

    const name = (query.name ?? "").trim();
    const grade = query.grade ?? "";
    const groupId = query.groupId ?? "";
    const rawNumber = query.number ?? "";
    const { schoolYear } = await loadTenant(admin, actor.tenantId);
    const className = normalizeClassName(query.className ?? "");
    const number = /^[1-9]\d?$/.test(rawNumber) ? Number(rawNumber) : null;
    if (name === "" || grade === "" || className === "" || number === null) {
      throw badRequest("이름, 학년, 반, 번호를 확인해 주세요.");
    }

    const classes = await readAll<PreviewClass>(
      admin,
      "classes",
      "id, grade, group_id, name",
      (q) => q.eq("tenant_id", actor.tenantId).eq("school_year", schoolYear),
    );
    // 가입(fn_class_ensure)과 같게, 같은 그룹과 이름의 다학년 학급(학년 없음)이 그 학년의 학급보다 먼저다.
    const named = classes.filter(
      (cls) =>
        cls.name.toLowerCase() === className.toLowerCase() &&
        (cls.group_id ?? "") === groupId,
    );
    const cls =
      named.find((k) => k.grade === null) ??
      named.find((k) => k.grade === grade);
    if (!cls) {
      return c.json({
        result: "no_class",
      } satisfies z.output<typeof connectPreviewResponseSchema>);
    }

    const [homeroomName, enrollments] = await Promise.all([
      loadHomeroomName(admin, actor.tenantId, cls.id),
      readAll<PreviewEnrollment>(
        admin,
        "student_enrollments",
        "student_id, number",
        (q) =>
          q
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .eq("status", "active")
            .eq("class_id", cls.id),
      ),
    ]);

    const names = await loadProfileNames(
      admin,
      enrollments.map((e) => e.student_id),
    );
    if (enrollments.some((e) => names.get(e.student_id) === name)) {
      return c.json({
        result: "already_signed_up",
        homeroomName,
      } satisfies z.output<typeof connectPreviewResponseSchema>);
    }
    const taken = enrollments.find((e) => e.number === number);
    if (taken) {
      const holder = names.get(taken.student_id) ?? "";
      const sameName =
        holder !== "" &&
        enrollments.filter((e) => names.get(e.student_id) === holder).length >
          1;
      return c.json({
        result: "number_taken",
        homeroomName,
        // 끝 별표는 가린 이름끼리 구분하는 표시라 실명을 보이는 사이트에는 붙이지 않는다.
        holderName: `${consoleMaskName(holder)}${sameName && consoleNamesMasked() ? "*" : ""}`,
      } satisfies z.output<typeof connectPreviewResponseSchema>);
    }
    return c.json({
      result: "ok",
      homeroomName,
    } satisfies z.output<typeof connectPreviewResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
