// GET /api/console/service-status?service=&grade=&groupId=&classId=&q=&page=&pageSize=
//
// W8 서비스별 현황표. 고른 서비스를 쓰는 학생만(교 #41) 현재 학년도 학년, 반, 번호 순으로 나눠 준다.
// 담임은 담당 학급만, 학교 관리자와 본사 대행은 전교를 본다. 이름은 담임만 실명이고 그 밖에는 서버에서 가린다.
// q 는 담임만 실명 부분 일치, 그 밖에는 성과 이름 전체 일치다(결정 61). 서비스별 열 값(detail)은 쪽에 보이는 학생만 읽는다. asOf 는 집계 기준일(보는 사람 시간대의 오늘)이다.

import type { z } from "zod";
import {
  serviceStatusQuerySchema,
  type serviceStatusResponseSchema,
} from "../../../shared/console/service-status.js";
import { ymdIn } from "../../../src/lib/time/day.js";
import { loadProfileNames, loadTenant } from "../../_lib/console/directory.js";
import {
  displayNamesFor,
  nameMatchesQuery,
} from "../../_lib/console/maskName.js";
import { paginate } from "../../_lib/console/paging.js";
import { loadServiceDetail } from "../../_lib/console/serviceStatus.js";
import { loadServiceUsage } from "../../_lib/console/serviceUsage.js";
import { loadScopedStudents } from "../../_lib/console/studentScope.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";
import { TimeZoneRequiredError } from "../../_lib/timeZone.js";

const guard = consoleAuth({
  unhandledMessage: "서비스별 현황표를 불러오지 못했습니다.",
  logLabel: "[console/service-status]",
  headers: { "Cache-Control": "no-store" },
});

export const serviceStatus = consoleFactory
  .createApp()
  .get("/", guard, validate("query", serviceStatusQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const viewerZone = c.var.timeZone;
    if (!viewerZone) throw new TimeZoneRequiredError();

    const query = c.req.valid("query");
    const service = query.service;
    const pageQuery = { page: query.page, pageSize: query.pageSize };
    const q = query.q?.trim().toLowerCase() || undefined;

    // 기관 읽기(orgType)는 학생 읽기와 서로 필요하지 않아 함께 시작한다.
    const [students, { orgType }] = await Promise.all([
      loadScopedStudents(
        admin,
        actor,
        {
          grade: query.grade || undefined,
          groupId: query.groupId || undefined,
          classId: query.classId || undefined,
        },
        { includeExtra: true },
      ),
      loadTenant(admin, actor.tenantId),
    ]);
    const ids = students.map((s) => s.studentId);
    const [names, usage] = await Promise.all([
      loadProfileNames(admin, ids),
      loadServiceUsage(admin, ids),
    ]);
    // 같은 학급에서 가린 이름이 겹치면 구분되게 한다. 쪽과 서비스 필터에 상관없이 학급 전체로 센다.
    const shownNames = displayNamesFor(
      actor,
      students.map((s) => ({
        id: s.studentId,
        group: s.classId,
        name: names.get(s.studentId) ?? "",
      })),
    );
    const matches = students
      .filter((s) => usage.get(s.studentId)?.includes(service))
      .filter(
        (s) => !q || nameMatchesQuery(actor, names.get(s.studentId) ?? "", q),
      );

    const paged = paginate(matches, pageQuery);
    const detail = await loadServiceDetail(
      admin,
      service,
      paged.items.map((s) => s.studentId),
    );
    return c.json({
      ...paged,
      asOf: ymdIn(new Date(), viewerZone),
      orgType,
      items: paged.items.map((s) => ({
        studentId: s.studentId,
        name: shownNames.get(s.studentId) ?? "",
        grade: s.grade,
        groupName: s.groupName,
        className: s.className,
        number: s.number,
        detail: detail.get(s.studentId) ?? null,
      })),
    } satisfies z.output<typeof serviceStatusResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
