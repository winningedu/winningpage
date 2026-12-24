// GET /api/console/enrollment-requests?page=1&pageSize=50
//
// W13 승인 대기 목록. 범위는 count 와 같다. 담임은 자기 학급으로 오는 신청만, 학교 관리자와 본사 대행은
// 기관 전체를 오래된 순으로 본다. 이름은 담임만 그대로 보고 그 밖에는 서버에서 가려 준다(교 #22).

import { allInOrder } from "@winning/core/concurrency/allInOrder.js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import type { Tables } from "@winning/core/db/database.types.js";
import {
  requestsQuerySchema,
  type requestsResponseSchema,
} from "@winning/shared/console/enrollment-requests.js";
import type { z } from "zod";
import {
  loadClassIndex,
  loadProfileNames,
  readAll,
} from "#api/_lib/console/directory.js";
import { displayNamesFor } from "#api/_lib/console/maskName.js";
import {
  fetchAllRows,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
} from "#api/_lib/console/paging.js";
import { scopeQuery } from "#api/_lib/console/scope.js";
import { readPage } from "#api/_lib/db/readPage.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";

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
    const { page } = query;
    const pageSize = Math.min(
      Number(query.pageSize ?? PAGE_SIZE_DEFAULT),
      PAGE_SIZE_MAX,
    );

    // 학급 읽기는 신청 목록을 기다리지 않는다. 신청 읽기의 오류가 먼저 응답이 된다.
    const classesRead = startEarly(loadClassIndex(admin, actor.tenantId));
    const { items: changes, total } = await readPage<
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
      (from, to) => {
        // scopeQuery 와 같은 범위(기관, 담임이면 도착 학급). 빌더 타입을 넘기면 타입 깊이 한계를 넘는다.
        const pending = admin
          .from("enrollment_changes")
          .select(
            "id, student_id, from_grade, from_class_id, from_number, to_grade, to_class_id, to_number, created_at",
            { count: "exact" },
          )
          .eq("status", "pending")
          .eq("tenant_id", actor.tenantId);
        return (
          actor.kind === "homeroom"
            ? pending.in("to_class_id", actor.classIds)
            : pending
        )
          .order("created_at")
          .order("id")
          .range(from, to);
      },
      page,
      pageSize,
      "enrollment_changes",
    );
    // 쪽이 달라도 같은 학급의 겹침이 보이도록, 이 쪽에 나온 학급의 대기 신청 전체로 가린다.
    const classIds = [
      ...new Set(changes.flatMap((ch) => ch.to_class_id ?? [])),
    ];
    const hasNoClass = changes.some((ch) => ch.to_class_id === null);
    const [classes, classPeers, noClassPeers] = await allInOrder(
      classesRead,
      classIds.length
        ? readAll<
            Pick<Tables<"enrollment_changes">, "student_id" | "to_class_id">
          >(admin, "enrollment_changes", "student_id, to_class_id", (q) =>
            scopeQuery(q, actor, { classColumn: "to_class_id" })
              .eq("status", "pending")
              .in("to_class_id", classIds),
          )
        : Promise.resolve([]),
      // 도착 학급이 없는 신청끼리도 한 묶음이다. 담임의 범위에는 이런 신청이 없다.
      hasNoClass
        ? fetchAllRows<
            Pick<Tables<"enrollment_changes">, "student_id" | "to_class_id">
          >((from, to) =>
            admin
              .from("enrollment_changes")
              .select("student_id, to_class_id")
              .eq("status", "pending")
              .eq("tenant_id", actor.tenantId)
              .is("to_class_id", null)
              .order("id")
              .range(from, to),
          )
        : Promise.resolve([]),
    );
    // 읽는 사이 처리된 신청의 학생도 이름이 나오도록 쪽의 행을 함께 센다. 같은 학생은 한 번만 센다.
    const masked = [...changes, ...classPeers, ...noClassPeers];
    const names = await loadProfileNames(
      admin,
      masked.map((ch) => ch.student_id),
    );
    // 묶음은 들어갈 학급이다.
    const shownNames = displayNamesFor(
      actor,
      masked.map((ch) => ({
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
      total,
      page,
      pageCount: Math.ceil(total / pageSize),
      items: changes.map((ch) => ({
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
