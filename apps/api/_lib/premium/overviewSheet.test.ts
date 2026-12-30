import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";
import { buildOverviewSheet } from "#api/_lib/premium/overviewSheet.js";
import { TimeZoneRequiredError } from "#api/_lib/timeZone.js";

const coachingBuilds = vi.hoisted(() => vi.fn());

vi.mock("#api/_lib/console/coachingBuild.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("#api/_lib/console/coachingBuild.js")>();
  return {
    buildCoaching: (...args: Parameters<typeof actual.buildCoaching>) => {
      coachingBuilds();
      return actual.buildCoaching(...args);
    },
  };
});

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

const session = (date: string, seconds: number) => ({
  profile_id: "s1",
  session_date: date,
  duration_seconds: seconds,
});

const EARLY = "2026-03-01T00:00:00.000Z";
const LATE = "2026-05-01T00:00:00.000Z";
const LATE_HIDDEN_AT = "2026-06-02T00:00:00.000Z";

const round = (id: string, schoolYear: number) => ({
  id,
  student_id: "s1",
  school_year: schoolYear,
  item: "내신결과 상담",
  round: 1,
  status: "등록",
});

const material = (
  id: string,
  createdAt: string,
  hiddenAt: string | null = null,
) => ({
  id,
  student_id: "s1",
  kind: "정기",
  item: "내신결과 상담",
  round_id: "r1",
  round: { round: 1 },
  file_name: `${id}.pdf`,
  size_bytes: 8,
  format: "pdf",
  created_at: createdAt,
  hidden_at: hiddenAt,
});

/** 그 읽기가 숨김 조건을 걸었을 때만 숨긴 자료를 뺀다. */
function unhidden(table: string, column: string) {
  const asked = kit.nullFilters.some(
    (f) => f.table === table && f.args[0] === column,
  );
  return (tables.premium_materials ?? []).filter(
    (m) => !asked || m.hidden_at === null,
  );
}

/** 6축에 점수가 생기도록 학습진단 한 건을 둔다. */
function addDiagnosis() {
  const axes = (names: string[]) => names.map((name) => ({ name, score: 62 }));
  tables.diagnosis_attempts = [{ id: "a1", profile_id: "s1" }];
  tables.diagnosis_reports = [
    {
      profile_id: "s1",
      attempt_id: "a1",
      diagnosed_at: "2026-09-01",
      payload: {
        learningAxes: axes([
          "목표 설정",
          "계획 설계",
          "실행 지속",
          "시간 관리",
          "학습 피드백",
          "학습 안정",
        ]),
        readiness: {
          areas: axes([
            "교과 관리",
            "수행 대응",
            "탐구 심화",
            "활동 연계",
            "기록 정리",
            "입시 전략",
          ]),
        },
      },
    },
  ];
  kit.rows.diagnosis_attempts = (f) =>
    matchRows(tables.diagnosis_attempts ?? [], f);
}

const firstRound = (sheet: Awaited<ReturnType<typeof buildOverviewSheet>>) =>
  sheet.materials?.items.find((i) => i.item === "내신결과 상담")?.rounds[0];

beforeEach(() => {
  coachingBuilds.mockClear();
  consent = true;
  spans = [];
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
    goal_timer_sessions: [],
    goal_student_state: [],
    teacher_memos: [{ student_id: "s1", tenant_id: "t1", body: "상담 메모" }],
    premium_rounds: [round("r0", 2025), round("r1", 2026)],
    // 최신순이다. 숨긴 자료가 가장 최근이다.
    premium_materials: [
      material("hidden", "2026-06-01T00:00:00.000Z", LATE_HIDDEN_AT),
      material("late", LATE),
      material("early", EARLY),
    ],
  };
  kit = createKitState();
  for (const table of Object.keys(tables)) {
    kit.rows[table] = (filters) => matchRows(tables[table] ?? [], filters);
  }
  kit.rows.premium_materials = (filters) =>
    matchRows(unhidden("premium_materials", "hidden_at"), filters);
  // 임베드한 수와 최신 날짜는 DB 가 세므로 가짜가 대신 센다.
  kit.rows.premium_rounds = (filters) =>
    matchRows(tables.premium_rounds ?? [], filters).map((row) => {
      const mine = unhidden("premium_rounds", "materials.hidden_at").filter(
        (m) => m.round_id === row.id,
      );
      return {
        ...row,
        materials: [{ count: mine.length }],
        latest: mine.slice(0, 1),
      };
    });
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
    viewerZone: "Europe/Paris", // tz-literal-ok: 요청 헤더의 시간대 값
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

  test("주간 목표가 있으면 기록 없는 날은 0시간 미달성이고 분모는 목표 설정일 6일이다", async () => {
    tables.goal_students = [
      {
        profile_id: "s1",
        status: "active",
        study_schedule: Object.fromEntries(
          [
            "monday",
            "tuesday",
            "wednesday",
            "thursday",
            "friday",
            "saturday",
          ].map((name) => [name, { ideal: 3, min: 2 }]),
        ),
      },
    ];

    const { studyTime } = await build();

    expect(studyTime).toMatchObject({ metDays: 2, setDays: 6 });
    expect(studyTime?.days[2]).toMatchObject({ date: "2026-09-12", hours: 0 });
  });

  test("타이머만 쓴 날은 그 시간을 세고 요일별 계획의 목표로 충족을 가른다", async () => {
    tables.goal_students = [
      {
        profile_id: "s1",
        status: "active",
        study_schedule: { saturday: { ideal: 3, min: 2 } },
      },
    ];
    tables.goal_daily_records = [];
    tables.goal_timer_sessions = [session("2026-09-12", 9000)];

    const { studyTime } = await build();

    expect(studyTime?.days[2]).toMatchObject({
      date: "2026-09-12",
      hours: 2.5,
    });
    expect(studyTime).toMatchObject({
      totalHours: 2.5,
      averageHours: 2.5 / 7,
      metDays: 1,
      setDays: 1,
    });
  });

  test.each([
    { record: 1, expected: 2.5 },
    { record: 3, expected: 3 },
  ])(
    "기록 $record 시간과 타이머 2.5시간은 더하지 않고 큰 값이다",
    async ({ record, expected }) => {
      tables.goal_daily_records = [day("2026-09-12", record)];
      tables.goal_timer_sessions = [session("2026-09-12", 9000)];

      expect((await build()).studyTime?.days[2]).toMatchObject({
        hours: expected,
      });
    },
  );

  test("같은 날의 타이머 구간은 합친다", async () => {
    tables.goal_daily_records = [];
    tables.goal_timer_sessions = [
      session("2026-09-12", 3600),
      session("2026-09-12", 1800),
    ];

    expect((await build()).studyTime?.days[2]).toMatchObject({ hours: 1.5 });
  });

  test("끝나지 않은 타이머 구간은 읽지 않는다", async () => {
    await build();

    expect(kit.nullFilters).toContainEqual({
      table: "goal_timer_sessions",
      method: "not",
      args: ["ended_at", "is", null],
    });
  });

  test("최근 7일 밖의 타이머 구간은 요청하지 않는다", async () => {
    let asked: Record<string, unknown> = {};
    kit.rows.goal_timer_sessions = (filters) => {
      asked = filters;
      return [];
    };

    await build();

    expect(asked).toEqual({
      profile_id: "s1",
      session_date: [
        "2026-09-10",
        "2026-09-11",
        "2026-09-12",
        "2026-09-13",
        "2026-09-14",
        "2026-09-15",
        "2026-09-16",
      ],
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

  test("선택 동의가 있는 계약 학부모에게는 아이디를 뺀 학생과 같은 항목을 준다", async () => {
    const sheet = await build({ kind: "parent", parentId: "p1" });

    const own = await build({ kind: "student" });
    expect(own.student.loginId).toBe("sky01");
    expect(sheet).toEqual({
      ...own,
      student: { ...own.student, loginId: null },
    });
    expect(spans[0]).toMatchObject({ p_parent: "p1", p_student: "s1" });
  });

  test("선택 동의가 없는 계약 학부모의 응답에는 진행과 공부시간 칸이 없다", async () => {
    consent = false;

    const sheet = await build({ kind: "parent", parentId: "p1" });

    expect(Object.keys(sheet)).toEqual(["student", "dday"]);
  });

  test("지난 제한 기간이 걸린 계약 학부모에게는 진행 칸만 없고 공부시간은 준다", async () => {
    // 최근 8일 구간은 열려 있고 그보다 앞에서 시작하는 구간은 막힌다.
    kit.rpc.fn_premium_parent_can_view = (args) => ({
      data: String(args.p_from) >= "2026-09-01",
      error: null,
    });

    const sheet = await build({ kind: "parent", parentId: "p1" });

    expect(Object.keys(sheet)).toEqual([
      "student",
      "dday",
      "studyTime",
      "materials",
    ]);
    expect(sheet.studyTime?.totalHours).toBe(6.5);
  });

  test("컨설턴트와 학생에게 지금 학년도의 자료함 요약을 숨긴 자료 없이 준다", async () => {
    for (const kind of ["consultant", "student"] as const) {
      const sheet = await build({ kind });

      expect(sheet.materials?.schoolYear).toBe(2026);
      expect(firstRound(sheet)).toMatchObject({
        roundId: "r1",
        status: "등록",
        materialCount: 2,
        lastUploadedAt: LATE,
      });
    }
  });

  test("계약 학부모에게는 볼 수 있는 자료만 다시 센 요약을 준다", async () => {
    // 먼저 만든 자료의 때만 막힌다.
    kit.rpc.fn_premium_parent_can_view = (args) => ({
      data: args.p_from !== EARLY,
      error: null,
    });

    const sheet = await build({ kind: "parent", parentId: "p1" });

    expect(firstRound(sheet)).toMatchObject({
      materialCount: 1,
      lastUploadedAt: LATE,
    });
  });

  test("계약 학부모가 다 볼 수 있어도 숨긴 자료는 세지 않는다", async () => {
    const sheet = await build({ kind: "parent", parentId: "p1" });

    expect(firstRound(sheet)).toMatchObject({
      materialCount: 2,
      lastUploadedAt: LATE,
    });
  });

  test("계약 학부모의 자료 목록을 읽지 못하면 없는 것처럼 주지 않고 던진다", async () => {
    kit.selectErrors.premium_materials = { message: "read failed" };

    await expect(build({ kind: "parent", parentId: "p1" })).rejects.toThrow(
      "read failed",
    );
  });

  test("어느 응답에도 코칭 메모가 없다", async () => {
    const sheets = await Promise.all([
      build(),
      build({ kind: "student" }),
      build({ kind: "parent", parentId: "p1" }),
    ]);

    expect(JSON.stringify(sheets)).not.toContain("상담 메모");
  });

  test("학생에게 한줄 진단, 우선 과제, 6축, 5대 역량, 서비스별 요약을 준다", async () => {
    addDiagnosis();

    const { coaching } = await build({ kind: "student" });

    expect(Object.keys(coaching ?? {}).sort()).toEqual([
      "axes",
      "careerPlan",
      "competencies",
      "highlights",
      "priorityTask",
      "serviceCards",
      "strengths",
      "studyMethods",
      "summary",
      "weaknesses",
    ]);
    expect(coaching?.axes).toHaveLength(6);
    expect(coaching?.competencies.map((c) => c.name)).toEqual([
      "학업역량",
      "진로역량",
      "탐구역량",
      "공동체역량",
      "발전가능성",
    ]);
    expect(coaching?.serviceCards).toHaveLength(6);
    expect(coaching?.summary).toContain("6축 중");
  });

  test.each([
    ["선생님", { kind: "consultant" } as const, true],
    [
      "선택 동의가 없는 계약 학부모",
      { kind: "parent", parentId: "p1" } as const,
      false,
    ],
  ])(
    "%s의 응답에는 코칭이 없고 계산하지도 않는다",
    async (_, viewer, consented) => {
      consent = consented;

      const sheet = await build(viewer);

      expect(sheet).not.toHaveProperty("coaching");
      expect(coachingBuilds).not.toHaveBeenCalled();
    },
  );

  test.each([
    ["학생", { kind: "student" } as const],
    ["학부모", { kind: "parent", parentId: "p1" } as const],
  ])(
    "%s 응답에는 메모, 상담 문구, 판정, 역량 근거, 원인 값, 접속 기록이 없다",
    async (_, viewer) => {
      addDiagnosis();
      tables.profiles = (tables.profiles ?? []).map((p) => ({
        ...p,
        last_seen_at: "2026-09-16T03:00:00.000Z",
      }));

      const sheet = await build(viewer);
      const body = JSON.stringify(sheet);

      expect(sheet.coaching).toBeDefined();
      for (const key of [
        "text",
        "points",
        "gradeInputCheck",
        "competencyGap",
        "goalOpinion",
        "coachingType",
        "signal",
        "signalSubLine",
        "verdicts",
        "evidence",
        "fallback",
        "lowest",
        "cause",
        "causeKey",
        "lastSeenAt",
      ]) {
        expect(body).not.toContain(`"${key}":`);
      }
      expect(body).not.toContain("상담 메모");
      expect(body).not.toContain("담임 선생님 관찰로 보완");
      expect(body).not.toContain("성적 입력값 확인");
      expect(body).not.toContain("2026-09-16T03:00:00.000Z");
    },
  );

  test("목표관리를 쓰는 학생의 시간대를 모르면 표는 주고 코칭만 뺀다", async () => {
    tables.profiles = [{ id: "s1", name: "김하늘", username: "sky01" }];

    const sheet = await build({ kind: "student" });

    expect(sheet.studyTime).toBeNull();
    expect(sheet).not.toHaveProperty("coaching");
  });

  test.each([
    ["학생", { kind: "student" } as const],
    ["학부모", { kind: "parent", parentId: "p1" } as const],
  ])(
    "%s 응답에 강점, 보완, 진로계획, 학습방법을 학생 문구로 준다",
    async (_, viewer) => {
      tables.profiles = (tables.profiles ?? []).map((p) => ({
        ...p,
        last_seen_at: "2026-09-01T03:00:00.000Z",
      }));

      const { coaching } = await build(viewer);

      expect(coaching?.strengths).toEqual([
        "서비스를 이용한 기록이 쌓이면 강점이 보여요.",
      ]);
      expect(coaching?.weaknesses).toContain(
        "최근 학습 기록이 없어요. 최소 목표시간부터 다시 시작해요.",
      );
      expect(coaching?.careerPlan?.[0]?.items[0]).toBe(
        "다시 시작할 날짜 정하기",
      );
      expect(coaching?.studyMethods).toContain(
        "다시 시작하는 첫 주는 최소 목표시간만 채우기",
      );
    },
  );

  test("목표를 정하지 않은 목표관리 카드는 회원에게 하는 말로 안내한다", async () => {
    const { coaching } = await build({ kind: "student" });

    expect(
      coaching?.serviceCards.find((c) => c.service === "goal"),
    ).toMatchObject({
      state: "no_goal",
      detail: "하루 이상, 최소 목표시간을 먼저 설정해 주세요",
    });
  });

  test("코칭을 담을 요청에 시간대가 없으면 TimeZoneRequiredError 를 던진다", async () => {
    await expect(
      buildOverviewSheet(createFakeAdmin(kit) as never, {
        studentId: "s1",
        tenantId: "t1",
        viewer: { kind: "student" },
        now: NOW,
      }),
    ).rejects.toThrow(TimeZoneRequiredError);
  });

  test.each([
    ["학생", { kind: "student" } as const],
    ["학부모", { kind: "parent", parentId: "p1" } as const],
  ])(
    "이탈 복귀 유형인 %s 응답의 우선 과제에는 접속 일수와 선생님에게 하는 말이 없다",
    async (_, viewer) => {
      tables.profiles = (tables.profiles ?? []).map((p) => ({
        ...p,
        last_seen_at: "2026-09-01T03:00:00.000Z",
      }));

      const sheet = await build(viewer);

      expect(sheet.coaching?.priorityTask).toBe(
        "최근 학습 기록이 없어 학습이 멈춘 상태입니다. 우선 과제는 최소 목표시간부터 다시 시작하는 것입니다.",
      );
      expect(JSON.stringify(sheet)).not.toContain("접속");
      expect(JSON.stringify(sheet)).not.toMatch(/\d+일간/);
    },
  );
});
