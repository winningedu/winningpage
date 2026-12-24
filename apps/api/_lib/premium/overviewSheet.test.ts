import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";
import { buildOverviewSheet } from "#api/_lib/premium/overviewSheet.js";

// 요약 함수의 계산은 U6 이 검증한다. 여기서는 넘기는 값과 담는 대상만 본다.
const readMaterialSummary = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/premium/materialSummary.js", () => ({
  readMaterialSummary,
}));
const MATERIALS = { schoolYear: 2026, items: [] };

// 2026-09-17(목) 12:00 UTC. 최근 7일은 9/10(목)부터 9/16(수).
const NOW = new Date("2026-09-17T12:00:00Z");

let kit: KitState;
let tables: Record<string, Record<string, unknown>[]>;
let consent: boolean;
let spans: Record<string, unknown>[];

const day = (date: string, hours: number) => ({
  profile_id: "s1",
  record_date: date,
  study_hours: hours,
  target_ideal_hours: 3,
  target_min_hours: 2,
});

beforeEach(() => {
  consent = true;
  spans = [];
  readMaterialSummary.mockReset().mockResolvedValue(MATERIALS);
  tables = {
    tenants: [{ id: "t1", school_year: 2026, product_kind: "프리미엄" }],
    profiles: [
      {
        id: "s1",
        name: "김하늘",
        username: "sky01",
        time_zone: "Europe/Paris", // tz-literal-ok: 학생 프로필의 시간대 값
      },
    ],
    student_enrollments: [
      {
        student_id: "s1",
        tenant_id: "t1",
        school_year: 2026,
        status: "active",
        grade: "고2",
      },
    ],
    premium_designations: [
      {
        student_id: "s1",
        tenant_id: "t1",
        end_date: "2026-12-31",
        time_zone: "Europe/Paris", // tz-literal-ok: 지정 기록의 시간대 값
        released_at: null,
      },
    ],
    diagnosis_attempts: [],
    growth_profiles: [],
    growth_reports: [],
    performance_sessions: [],
    selfeval_sessions: [],
    inquiry_sessions: [],
    diagnosis_reports: [{ profile_id: "s1", attempt_id: "a1" }],
    goal_students: [
      { profile_id: "s1", status: "active", study_schedule: null },
    ],
    goal_daily_records: [
      day("2026-09-10", 3),
      day("2026-09-11", 1),
      day("2026-09-16", 2.5),
      // 오늘 기록은 세지 않는다.
      day("2026-09-17", 9),
    ],
    teacher_memos: [{ student_id: "s1", tenant_id: "t1", body: "상담 메모" }],
  };
  kit = createKitState();
  for (const table of Object.keys(tables)) {
    kit.rows[table] = (filters) => matchRows(tables[table] ?? [], filters);
  }
  // 한 행만 읽는 테이블은 첫 행을 준다.
  kit.rows.tenants = () => ({ school_year: 2026, product_kind: "프리미엄" });
  kit.rpc.fn_premium_parent_can_view = (args) => {
    spans.push(args);
    return { data: consent, error: null };
  };
});

const build = (
  viewer: Parameters<typeof buildOverviewSheet>[1]["viewer"] = {
    kind: "consultant",
  },
) =>
  buildOverviewSheet(createFakeAdmin(kit) as never, {
    studentId: "s1",
    tenantId: "t1",
    viewer,
    now: NOW,
  });

describe("buildOverviewSheet", () => {
  test("컨설턴트에게 학생, D-day, 6종 상태, 최근 7일 공부시간을 준다", async () => {
    const sheet = await build();

    expect(sheet.student).toEqual({
      name: "김하늘",
      loginId: "sky01",
      grade: "고2",
    });
    expect(sheet.dday).toBe(105);
    expect(sheet.progress).toEqual({
      doneCount: 2,
      services: {
        diagnosis: "done",
        goal: "done",
        growth: "not_started",
        performance: "not_started",
        selfeval: "not_started",
        inquiry: "not_started",
      },
    });
    expect(sheet.studyTime?.days.map((d) => [d.date, d.hours])).toEqual([
      ["2026-09-10", 3],
      ["2026-09-11", 1],
      ["2026-09-12", 0],
      ["2026-09-13", 0],
      ["2026-09-14", 0],
      ["2026-09-15", 0],
      ["2026-09-16", 2.5],
    ]);
    expect(sheet.studyTime).toMatchObject({
      totalHours: 6.5,
      averageHours: 6.5 / 7,
      metDays: 2,
    });
  });

  test("목표가 하나도 없으면 달성 일수는 null 이다", async () => {
    tables.goal_students = [];
    tables.goal_daily_records = [];

    expect((await build()).studyTime?.metDays).toBeNull();
  });

  test("학생 시간대를 모르면 공부시간은 null 이다", async () => {
    tables.profiles = [{ id: "s1", name: "김하늘", username: "sky01" }];

    expect((await build()).studyTime).toBeNull();
  });

  test("학생과 학부모에게 D-day 는 60일 전부터 보인다", async () => {
    expect((await build({ kind: "student" })).dday).toBeNull();
    expect((await build({ kind: "parent", parentId: "p1" })).dday).toBeNull();
  });

  test("선택 동의가 있는 계약 학부모에게는 학생과 같은 항목을 준다", async () => {
    const sheet = await build({ kind: "parent", parentId: "p1" });

    expect(sheet).toEqual(await build({ kind: "student" }));
    expect(spans[0]).toMatchObject({ p_parent: "p1", p_student: "s1" });
  });

  test("지금 학년도의 리포트와 옵션 요약을 함께 준다", async () => {
    expect((await build()).materials).toEqual(MATERIALS);
    expect(readMaterialSummary).toHaveBeenCalledWith(
      expect.anything(),
      "s1",
      2026,
    );
  });

  test("선택 동의가 없는 계약 학부모의 응답에는 진행, 공부시간, 리포트 칸이 없다", async () => {
    consent = false;

    const sheet = await build({ kind: "parent", parentId: "p1" });

    expect(Object.keys(sheet)).toEqual(["student", "dday"]);
    expect(readMaterialSummary).not.toHaveBeenCalled();
  });

  test("어느 응답에도 코칭 메모가 없다", async () => {
    const sheets = await Promise.all([
      build(),
      build({ kind: "student" }),
      build({ kind: "parent", parentId: "p1" }),
    ]);

    expect(JSON.stringify(sheets)).not.toContain("상담 메모");
  });
});
