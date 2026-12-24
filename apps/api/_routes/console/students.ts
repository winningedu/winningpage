// GET /api/console/students?tab=&grade=&groupId=&classId=&q=&serviceStatus=&page=&pageSize=
//
// W6 학생 관리. 기관의 현재 학년도 재학생을 학년, 그룹, 반, 번호(번호 없음은 뒤) 순으로 나눠 준다.
// 담임은 담당 학급 학생만 실명으로, 학교 관리자와 본사 대행은 전교를 가린 이름으로 본다(서버가 가린다).
// 가입하지 않은 학생의 명단 줄은 전체 탭에 미회원가입으로 같이 나온다(실제 학생이 가입하면 가려진다).
// scopeTotal 은 필터 없이 범위 안의 학생 수라 "학생 없음"과 "조건에 맞는 학생 없음"을 가른다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { gradeFilterMatches } from "@winning/core/console/enrollmentInput.js";
import type { Tables } from "@winning/core/db/database.types.js";
import { diffDaysYMD } from "@winning/core/goal/calc/index.js";
import { ymdIn } from "@winning/core/time/day.js";
import {
  type studentListResponseSchema,
  studentsQuerySchema,
} from "@winning/shared/console/students.js";
import type { z } from "zod";
import { loadDiagnosisStatus } from "#api/_lib/console/diagnosisStatus.js";
import {
  compareClassName,
  gradeRank,
  loadClassIndex,
  loadTenant,
  readAll,
} from "#api/_lib/console/directory.js";
import {
  loadExtraClasses,
  loadStudentIdsWithExtraIn,
  readByStudentChunks,
} from "#api/_lib/console/extraClasses.js";
import { rateBucket } from "#api/_lib/console/goalRate.js";
import { loadGoalStatus } from "#api/_lib/console/goalStatus.js";
import {
  displayNamesFor,
  nameMatchesQuery,
} from "#api/_lib/console/maskName.js";
import { paginate } from "#api/_lib/console/paging.js";
import { loadPerformanceStatus } from "#api/_lib/console/performanceStatus.js";
import { hiddenPendingIds } from "#api/_lib/console/rosterPending.js";
import { assertInScope, scopeQuery } from "#api/_lib/console/scope.js";
import { serviceFlags } from "#api/_lib/console/serviceSummary.js";
import { loadServiceUsage } from "#api/_lib/console/serviceUsage.js";
import {
  resolveThresholds,
  specialReasonsOf,
} from "#api/_lib/console/special.js";
import { visibleNumber } from "#api/_lib/console/studentScope.js";
import type { ServiceKey } from "#api/_lib/console/types.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  doneCount,
  hasServiceIn,
  loadConsoleDdays,
} from "#api/_lib/premium/consoleColumns.js";
import { loadServiceProgress } from "#api/_lib/premium/serviceProgress.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

interface ProfileSummary {
  name: string;
  loginId: string | null;
  joinedAt: string | null;
  lastSeenAt: string | null;
}

type EnrollmentRow = Pick<
  Tables<"student_enrollments">,
  "student_id" | "grade" | "class_id" | "number" | "version"
>;

type ProfileRow = Pick<
  Tables<"profiles">,
  "id" | "name" | "username" | "created_at" | "last_seen_at"
>;

/** 가입하지 않은 학생의 명단 줄(미회원가입, roster_pending_students). 실제 학생 id 가 없다. */
type PendingRow = Pick<
  Tables<"roster_pending_students">,
  "id" | "name" | "grade" | "class_id" | "number"
>;

/** 목록 거름이 보는 한 줄. extraClassIds 는 재학생만 갖는다. */
interface PassInput {
  grade: string | null;
  classId: string | null;
  name: string;
  extraClassIds?: string[];
}

const COLUMNS = "student_id, grade, class_id, number, version";
const PENDING_COLUMNS = "id, name, grade, class_id, number";

const PROFILE_CHUNK = 100;

/** 이번 주(어제까지 7일) 달성율(반올림한 %). 목표 설정일이 없는 학생은 맵에 없다. */
async function loadWeeklyRates(
  admin: SupabaseClient,
  goalStudentIds: string[],
): Promise<Map<string, number>> {
  const status = await loadGoalStatus(admin, goalStudentIds);
  return new Map(
    [...status].flatMap(([id, g]) =>
      g.weeklyRate === null ? [] : [[id, g.weeklyRate] as const],
    ),
  );
}

const weeklyGoalLevel = (rate: number | undefined) =>
  rate === undefined ? null : rateBucket(rate);

/** 특이학생으로 지정된 학생 id(기관 전체). */
async function loadFlagged(
  admin: SupabaseClient,
  tenantId: string,
): Promise<Set<string>> {
  const rows = await readAll<{ student_id: string }>(
    admin,
    "student_flags",
    "student_id",
    (q) => q.eq("tenant_id", tenantId),
    "student_id",
  );
  return new Set(rows.map((r) => r.student_id));
}
/** 이름, 로그인 아이디, 가입 시각(ISO Z), 최근 접속 시각. in 목록이 URL 한도를 넘지 않게 100명씩 읽는다. */
async function loadProfiles(
  admin: SupabaseClient,
  ids: string[],
): Promise<Map<string, ProfileSummary>> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += PROFILE_CHUNK) {
    chunks.push(ids.slice(i, i + PROFILE_CHUNK));
  }
  const pages = await Promise.all(
    chunks.map((chunk) =>
      readAll<ProfileRow>(
        admin,
        "profiles",
        "id, name, username, created_at, last_seen_at",
        (q) => q.in("id", chunk),
      ),
    ),
  );
  return new Map(
    pages.flat().map((p) => [
      p.id,
      {
        name: p.name ?? "",
        loginId: p.username,
        joinedAt: p.created_at ? new Date(p.created_at).toISOString() : null,
        lastSeenAt: p.last_seen_at,
      },
    ]),
  );
}

const guard = consoleAuth({
  unhandledMessage: "학생 목록을 불러오지 못했습니다.",
  logLabel: "[console/students]",
  headers: { "Cache-Control": "no-store" },
});

export const students = consoleFactory
  .createApp()
  .get("/", guard, validate("query", studentsQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const viewerZone = c.var.timeZone;
    if (!viewerZone) throw new TimeZoneRequiredError();

    const input = c.req.valid("query");
    const pageQuery = { page: input.page, pageSize: input.pageSize };
    const tab = input.tab ?? "all";
    const special = input.special === "1";
    const grade = input.grade || undefined;
    const groupId = input.groupId || undefined;
    const classId = input.classId || undefined;
    const q = input.q?.trim().toLowerCase();
    // 담임이 담당 밖 학급을 지정하면 그 학급이 있는지 알려 주지 않는다.
    if (classId) assertInScope(actor, { tenantId: actor.tenantId, classId });

    // 기관 행, 기준값(같은 행의 다른 열), 학급 목록은 서로 필요하지 않아 함께 시작한다.
    const [{ schoolYear, orgType, isPremium }, thresholdRead, classes] =
      await Promise.all([
        loadTenant(admin, actor.tenantId),
        admin
          .from("tenants")
          .select(
            "special_exec_rate_pct, special_inactive_days, special_feedback_wait_days",
          )
          .eq("id", actor.tenantId)
          .maybeSingle(),
        loadClassIndex(admin, actor.tenantId),
      ]);
    if (thresholdRead.error) throw new Error("tenant threshold lookup failed");
    const thresholds = resolveThresholds(thresholdRead.data);
    // 가입 전 명단 줄은 학년도만 있으면 읽을 수 있어 재학생 읽기와 함께 시작한다.
    const [primary, pendingAll, extraOnlyIds] = await Promise.all([
      readAll<EnrollmentRow>(admin, "student_enrollments", COLUMNS, (query) =>
        scopeQuery(query, actor, { classColumn: "class_id" })
          .eq("school_year", schoolYear)
          .eq("status", "active"),
      ),
      readAll<PendingRow>(
        admin,
        "roster_pending_students",
        PENDING_COLUMNS,
        (query) =>
          scopeQuery(query, actor, { classColumn: "class_id" }).eq(
            "school_year",
            schoolYear,
          ),
      ),
      // 담임은 추가 반으로만 맡은 학생도 본다. 그 학생의 학적(주 학급)은 담당 학급 밖이라 따로 읽는다.
      actor.kind === "homeroom"
        ? loadStudentIdsWithExtraIn(
            admin,
            actor.tenantId,
            schoolYear,
            actor.classIds,
          )
        : Promise.resolve([]),
    ]);
    const known = new Set(primary.map((e) => e.student_id));
    const extraOnly = await readByStudentChunks(
      extraOnlyIds.filter((id) => !known.has(id)),
      (chunk) =>
        readAll<EnrollmentRow>(admin, "student_enrollments", COLUMNS, (query) =>
          query
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .eq("status", "active")
            .in("student_id", chunk),
        ),
    );
    // 추가 반으로만 맡은 학생은 주 학급 번호를 담임에게 보이지 않는다(번호 미입력으로 보인다).
    const current = [...primary, ...extraOnly].map((e) => ({
      ...e,
      number: visibleNumber(actor, e.class_id, e.number),
    }));
    const extraClassIdsOf = new Map<string, string[]>();
    for (const link of await loadExtraClasses(
      admin,
      actor.tenantId,
      schoolYear,
      current.map((e) => e.student_id),
    )) {
      extraClassIdsOf.set(link.student_id, [
        ...(extraClassIdsOf.get(link.student_id) ?? []),
        link.class_id,
      ]);
    }
    const profiles = await loadProfiles(
      admin,
      current.map((e) => e.student_id),
    );
    const nameOf = (e: EnrollmentRow) => profiles.get(e.student_id)?.name ?? "";
    const hidden = hiddenPendingIds(
      pendingAll.map((p) => ({
        id: p.id,
        name: p.name,
        classId: p.class_id,
        number: p.number,
      })),
      current.map((e) => ({
        name: nameOf(e),
        classId: e.class_id,
        number: e.number,
      })),
    );
    const pendingRows = pendingAll.filter((p) => !hidden.has(p.id));
    const shownNames = displayNamesFor(actor, [
      ...current.map((e) => ({
        id: e.student_id,
        group: e.class_id,
        name: nameOf(e),
      })),
      ...pendingRows.map((p) => ({
        id: p.id,
        group: p.class_id,
        name: p.name,
      })),
    ]);
    const classOf = (e: EnrollmentRow) =>
      e.class_id ? classes.get(e.class_id) : undefined;
    const classOfRow = (r: EnrollmentRow | PendingRow) =>
      r.class_id ? classes.get(r.class_id) : undefined;
    const isEnrollment = (r: EnrollmentRow | PendingRow): r is EnrollmentRow =>
      "student_id" in r;
    const keyOf = (r: EnrollmentRow | PendingRow) =>
      isEnrollment(r) ? r.student_id : r.id;
    const passes = (x: PassInput) =>
      // 주 학급에서 맞지 않아도 추가 반의 학년이 맞으면 보인다.
      (gradeFilterMatches(
        grade,
        x.grade,
        x.classId ? classes.get(x.classId)?.grade : undefined,
      ) ||
        (x.extraClassIds ?? []).some((id) =>
          gradeFilterMatches(
            grade,
            classes.get(id)?.grade ?? null,
            classes.get(id)?.grade,
          ),
        )) &&
      // 주 학급이나 추가 반 어느 쪽이든 맞으면 보인다.
      (!classId ||
        x.classId === classId ||
        x.extraClassIds?.includes(classId) === true) &&
      (!groupId ||
        [x.classId, ...(x.extraClassIds ?? [])].some(
          (id) => id !== null && classes.get(id)?.groupId === groupId,
        )) &&
      (!q || nameMatchesQuery(actor, x.name, q));
    const compareRows = (
      a: EnrollmentRow | PendingRow,
      b: EnrollmentRow | PendingRow,
    ) =>
      gradeRank(a.grade) - gradeRank(b.grade) ||
      (classOfRow(a)?.groupName ?? "").localeCompare(
        classOfRow(b)?.groupName ?? "",
        "ko",
      ) ||
      compareClassName(classOfRow(a)?.name ?? "", classOfRow(b)?.name ?? "") ||
      (a.number ?? 100) - (b.number ?? 100) ||
      keyOf(a).localeCompare(keyOf(b));
    const matches = current.filter((e) =>
      passes({
        grade: e.grade,
        classId: e.class_id,
        name: nameOf(e),
        extraClassIds: extraClassIdsOf.get(e.student_id) ?? [],
      }),
    );
    matches.sort(compareRows);

    // 서비스 탭과 특이학생 거르기는 쪽을 나누기 전에 해야 하므로 그때는 모든 후보를 읽고,
    // 아니면 보이는 쪽만 읽는다.
    const services = new Map<string, ServiceKey[]>();
    const usedOf = (id: string) => services.get(id) ?? [];
    const ensureServices = async (ids: string[]) => {
      const missing = ids.filter((id) => !services.has(id));
      if (missing.length === 0) return;
      for (const [id, used] of await loadServiceUsage(admin, missing)) {
        services.set(id, used);
      }
    };
    let listed = matches;
    if (tab !== "all") {
      await ensureServices(matches.map((e) => e.student_id));
      listed = matches.filter((e) => {
        const used = usedOf(e.student_id);
        return tab === "none"
          ? used.length === 0
          : used.includes(tab as ServiceKey);
      });
    }

    // 서비스 상태는 프리미엄 기관만 거른다. 거를 때는 후보 전부를, 아니면 보이는 쪽만 읽는다.
    const serviceStatus = isPremium ? input.serviceStatus : undefined;
    let progress: Awaited<ReturnType<typeof loadServiceProgress>> | undefined;
    if (serviceStatus) {
      const all = await loadServiceProgress(
        admin,
        listed.map((e) => e.student_id),
      );
      listed = listed.filter((e) =>
        hasServiceIn(all, e.student_id, serviceStatus),
      );
      progress = all;
    }

    // 접속한 날과 오늘의 달력 날짜 차이(보는 사람 시간대). 기록이 없으면 null(미접속으로 잡지 않는다).
    const today = ymdIn(new Date(), viewerZone);
    const daysSince = (at: string | null | undefined) =>
      at ? diffDaysYMD(ymdIn(at, viewerZone), today) : null;
    const extrasOf = async (rows: EnrollmentRow[]) => {
      const ids = rows.map((e) => e.student_id);
      // 진단 현황과 특이학생 지정은 id 만 있으면 읽을 수 있어 서비스 이용 읽기와 함께 시작한다.
      const [, diagnosis, flagged] = await Promise.all([
        ensureServices(ids),
        loadDiagnosisStatus(admin, ids),
        loadFlagged(admin, actor.tenantId),
      ]);
      const [rates, performance] = await Promise.all([
        loadWeeklyRates(
          admin,
          ids.filter((id) => usedOf(id).includes("goal")),
        ),
        loadPerformanceStatus(
          admin,
          ids.filter((id) => usedOf(id).includes("performance")),
        ),
      ]);
      // 가장 최근 제출이 평가를 기다리면 제출일(보는 사람 시간대)부터 오늘까지의 달력 날짜 차이.
      const feedbackWaitingDaysOf = (id: string) => {
        const status = performance.get(id);
        return status?.feedback === "waiting" && status.lastSubmittedAt
          ? diffDaysYMD(ymdIn(status.lastSubmittedAt, viewerZone), today)
          : null;
      };
      const reasonsOf = (id: string) =>
        specialReasonsOf(
          {
            weeklyRate: rates.get(id) ?? null,
            urgency: diagnosis.get(id)?.urgency ?? null,
            lastSeenDays: daysSince(profiles.get(id)?.lastSeenAt),
            feedbackWaitingDays: feedbackWaitingDaysOf(id),
            flagged: flagged.has(id),
          },
          thresholds,
        );
      return { diagnosis, rates, reasonsOf };
    };
    let extras: Awaited<ReturnType<typeof extrasOf>>;
    if (special) {
      extras = await extrasOf(listed);
      listed = listed.filter((e) => extras.reasonsOf(e.student_id).length > 0);
    }
    // 가입하지 않은 학생은 서비스를 쓰는 학생이 아니라 전체 탭에만 나오고, 특이학생에는 들지 않는다.
    const showsPending = tab === "all" && !special && !serviceStatus;
    const pendingListed = showsPending
      ? pendingRows.filter((p) =>
          passes({ grade: p.grade, classId: p.class_id, name: p.name }),
        )
      : [];
    const paged = paginate(
      [...listed, ...pendingListed].sort(compareRows),
      pageQuery,
    );
    const pagedStudents = paged.items.filter(isEnrollment);
    if (!special) extras = await extrasOf(pagedStudents);
    await ensureServices(pagedStudents.map((e) => e.student_id));
    const pagedIds = pagedStudents.map((e) => e.student_id);
    const [pageProgress, ddays] = isPremium
      ? await Promise.all([
          progress ?? loadServiceProgress(admin, pagedIds),
          loadConsoleDdays(admin, actor.tenantId, pagedIds),
        ])
      : [undefined, undefined];
    return c.json({
      total: paged.total,
      scopeTotal: current.length + (showsPending ? pendingRows.length : 0),
      page: paged.page,
      pageSize: pageQuery.pageSize,
      orgType,
      specialExecRatePct: thresholds.execRatePct,
      specialInactiveDays: thresholds.inactiveDays,
      specialFeedbackWaitDays: thresholds.feedbackWaitDays,
      pageCount: paged.pageCount,
      items: paged.items.map((e) => {
        if (!isEnrollment(e)) {
          const pendingClass = classOfRow(e);
          return {
            pending: true,
            studentId: e.id,
            displayName: shownNames.get(e.id) ?? "",
            joinedAt: null,
            grade: e.grade,
            groupId: pendingClass?.groupId ?? null,
            groupName: pendingClass?.groupName ?? null,
            classId: e.class_id,
            className: pendingClass?.name ?? null,
            number: e.number,
            extraClasses: [],
            services: serviceFlags([]),
            serviceCount: 0,
            urgency: null,
            weeklyGoalRate: null,
            weeklyGoalLevel: null,
            specialReasons: [],
            canEdit: false,
            enrollmentVersion: 0,
          };
        }
        const cls = classOf(e);
        const used = usedOf(e.student_id);
        return {
          studentId: e.student_id,
          displayName: shownNames.get(e.student_id) ?? "",
          joinedAt: profiles.get(e.student_id)?.joinedAt ?? null,
          grade: e.grade,
          groupId: cls?.groupId ?? null,
          groupName: cls?.groupName ?? null,
          classId: e.class_id,
          className: cls?.name ?? null,
          number: e.number,
          extraClasses: (extraClassIdsOf.get(e.student_id) ?? []).flatMap(
            (id) => {
              const extraClass = classes.get(id);
              return extraClass
                ? [{ classId: id, className: extraClass.name }]
                : [];
            },
          ),
          services: serviceFlags(used),
          serviceCount: used.length,
          urgency: extras.diagnosis.get(e.student_id)?.urgency ?? null,
          weeklyGoalRate: extras.rates.get(e.student_id) ?? null,
          weeklyGoalLevel: weeklyGoalLevel(extras.rates.get(e.student_id)),
          specialReasons: extras.reasonsOf(e.student_id),
          // 학적 수정 API 가 허용하는 행위자만(담임, 학교 관리자, 읽기 전용이 아닌 본사 대행). 읽기 전용 대행은 쓰기가 403 이다.
          // 담임은 주 학급 학생만 고칠 수 있고, 추가 반으로만 맡은 학생은 보기만 한다.
          canEdit:
            !actor.readOnly &&
            (actor.kind !== "homeroom" ||
              (e.class_id !== null && actor.classIds.includes(e.class_id))),
          enrollmentVersion: e.version,
          ...(pageProgress && {
            premium: {
              loginId: profiles.get(e.student_id)?.loginId ?? null,
              doneCount: doneCount(pageProgress, e.student_id),
              dday: ddays?.get(e.student_id) ?? null,
            },
          }),
        };
      }),
    } satisfies z.output<typeof studentListResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
