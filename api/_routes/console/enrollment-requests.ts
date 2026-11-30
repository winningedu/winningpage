// GET /api/console/enrollment-requests?page=1&pageSize=50
//
// W13 승인 대기 목록. 범위는 count 와 같다. 담임은 자기 학급으로 오는 신청만, 학교 관리자와 본사 대행은
// 기관 전체를 오래된 순으로 본다. 이름은 담임만 그대로 보고 그 밖에는 서버에서 가려 준다(교 #22).

import type { z } from "zod";
import {
  requestsQuerySchema,
  type requestsResponseSchema,
} from "../../../shared/console/enrollment-requests.js";
import { allInOrder } from "../../../src/lib/concurrency/allInOrder.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import type { Tables } from "../../../src/types/database.types.js";
import {
  loadClassIndex,
  loadProfileNames,
  readAll,
} from "../../_lib/console/directory.js";
import { displayNamesFor } from "../../_lib/console/maskName.js";
import {
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  paginate,
} from "../../_lib/console/paging.js";
import { scopeQuery } from "../../_lib/console/scope.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = consoleAuth({
  unhandledMessage: "신청 목록을 불러오지 못했습니다.",
  logLabel: "[console/enrollment-requests]",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentRequests = consoleFactory
  .createApp()
  .get("/", guard, validate("query", requestsQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const query = c.req.valid("query");
    const pageQuery = {
      page: Number(query.page ?? 1),
      pageSize: Math.min(
        Number(query.pageSize ?? PAGE_SIZE_DEFAULT),
        PAGE_SIZE_MAX,
      ),
    };

    // 학급 읽기는 신청 목록을 기다리지 않는다. 신청 읽기의 오류가 먼저 응답이 된다.
    const classesRead = startEarly(loadClassIndex(admin, actor.tenantId));
    const changes = await readAll<
      Pick<
        Tables<"enrollment_changes">,
        | "id"
        | "student_id"
        | "from_grade"
        | "from_class_id"
        | "from_number"
        | "to_grade"
        | "to_class_id"
        | "to_number"
        | "created_at"
      >
    >(
      admin,
      "enrollment_changes",
      "id, student_id, from_grade, from_class_id, from_number, to_grade, to_class_id, to_number, created_at",
      (q) =>
        scopeQuery(q, actor, { classColumn: "to_class_id" }).eq(
          "status",
          "pending",
        ),
    );
    changes.sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
    );

    const paged = paginate(changes, pageQuery);
    const [classes, names] = await allInOrder(
      classesRead,
      loadProfileNames(
        admin,
        changes.map((ch) => ch.student_id),
      ),
    );
    // 쪽이 달라도 같은 학급의 겹침이 보이도록 전체 목록으로 가린다. 묶음은 들어갈 학급이다.
    const shownNames = displayNamesFor(
      actor,
      changes.map((ch) => ({
        id: ch.student_id,
        group: ch.to_class_id,
        name: names.get(ch.student_id) ?? "",
      })),
    );
    const slot = (
      grade: string | null,
      classId: string | null,
      number: number | null,
    ) => {
      const cls = classId ? classes.get(classId) : undefined;
      return {
        grade,
        groupName: cls?.groupName ?? null,
        className: cls?.name ?? null,
        number,
      };
    };

    return c.json({
      ...paged,
      items: paged.items.map((ch) => ({
        changeId: ch.id,
        studentId: ch.student_id,
        studentName: shownNames.get(ch.student_id) ?? "",
        from: slot(ch.from_grade, ch.from_class_id, ch.from_number),
        to: slot(ch.to_grade, ch.to_class_id, ch.to_number),
        gradeChanges: ch.from_grade !== ch.to_grade,
        createdAt: ch.created_at,
      })),
    } satisfies z.output<typeof requestsResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
