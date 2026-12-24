// 프리미엄 알림톡 발송. 알림 행이 받는 사람을 정하고, 벤더 호출은 가짜로 바꾼다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));

import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";
import {
  sendConsultantChangeNotifications,
  sendDesignationNotifications,
  sendPremiumNotifications,
} from "#api/_lib/premium/notify.js";

const STUDENT = "student-1";
const PARENT = "parent-1";

let db: FakeDb;
let logs: Record<string, unknown>[];

/** 행 가짜에 발송 이력 insert 만 더한다. */
function client() {
  const fake = createFakeSupabase(db);
  return {
    ...fake,
    from: (table: string) =>
      Object.assign(fake.from(table), {
        insert: (row: Record<string, unknown>) => {
          logs.push(row);
          db.tables.alimtalk_send_logs?.push(row);
          return {
            select: () => ({
              maybeSingle: async () => ({ data: { id: 1 }, error: null }),
            }),
          };
        },
      }),
  } as never;
}

function row(id: string, recipient: string, type: string, event: string) {
  return {
    id,
    recipient_id: recipient,
    student_id: STUDENT,
    designation_id: "designation-1",
    notification_id: type,
    event_key: `${type}:${recipient}:${event}`,
  };
}

/** 벤더가 받은 요청 값. */
const sent = () =>
  outbound.fetch.mock.calls.map(
    ([, init]) => new URLSearchParams(init.body as string),
  );

beforeEach(() => {
  logs = [];
  db = createFakeDb({
    tables: {
      profiles: [
        { id: STUDENT, name: "김하늘", phone: "01000000001" },
        { id: PARENT, name: "김부모", phone: "01000000002" },
        { id: "mentor-1", name: "박담임", phone: null },
        { id: "admin-1", name: "본사", phone: "01000000004" },
      ],
      alimtalk_send_logs: [],
      premium_designations: [
        {
          id: "designation-1",
          phone: "010-0000-0009",
          start_date: "2027-01-05",
          end_date: "2027-12-31",
        },
      ],
      premium_materials: [
        { id: "material-1", item: "학교" },
        { id: "material-2", item: "수시카드" },
      ],
      premium_consult_requests: [{ id: 7, service: "재등록" }],
      teachers: [
        { profile_id: "mentor-1", phone: "01000000003", deleted_at: null },
        { id: "teacher-1", name: "박담임", deleted_at: null },
      ],
      enrollment_changes: [
        {
          id: "change-1",
          student_id: STUDENT,
          tenant_id: "premium-1",
          school_year: 2026,
          to_class_id: "class-B",
          base_version: 3,
          status: "applied",
        },
      ],
      teacher_class_assignments: [
        { class_id: "class-B", teacher_id: "teacher-1" },
      ],
      premium_notifications: [
        row("n8", STUDENT, "N-13", "change-1"),
        row("n9", STUDENT, "N-13", "old-change"),
        row("n6", STUDENT, "N-01", "designation-1"),
        row("n7", PARENT, "N-01", "designation-1"),
        row("n4", "mentor-1", "N-07", "7"),
        row("n5", "admin-1", "N-07", "7"),
        row("n1", STUDENT, "N-04", "material-1"),
        row("n2", PARENT, "N-04", "material-1"),
        row("n3", STUDENT, "N-06", "material-2"),
      ],
    },
  });
  outbound.fetch.mockReset().mockResolvedValue({
    status: 200,
    text: async () => JSON.stringify({ code: 0, info: { mid: "1" } }),
  });
  vi.stubEnv("SITE", "winning");
  vi.stubEnv("ALIGO_CHANNEL", "");
  vi.stubEnv("ALIGO_DRY_RUN", "");
  vi.stubEnv("ALIGO_SENDER_KEY", "sender-key");
  vi.stubEnv("ALIGO_TPL_PREMIUM_GUIDE", "tpl-guide");
  vi.stubEnv("ALIGO_TPL_PREMIUM_REPORT", "tpl-report");
  vi.stubEnv("ALIGO_TPL_PREMIUM_CONSULT", "tpl-consult");
  vi.stubEnv("ALIGO_TPL_PREMIUM_DESIGNATED", "tpl-designated");
  vi.stubEnv("ALIGO_TPL_PREMIUM_CONSULTANT_CHANGED", "tpl-changed");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("자료 알림(N-04, N-06)", () => {
  test("알림 행의 받는 사람에게 보낸다. 학생은 지정 휴대폰, 학부모는 회원 휴대폰이다", async () => {
    await sendPremiumNotifications(client(), ["n1", "n2"]);

    expect(sent().map((p) => [p.get("receiver_1"), p.get("tpl_code")])).toEqual(
      [
        ["01000000009", "tpl-guide"],
        ["01000000002", "tpl-guide"],
      ],
    );
    expect(sent()[1]?.get("message_1")).toContain(
      "김하늘 학생의 학교 안내문이 등록되었습니다.",
    );
    expect(logs.map((l) => [l.profile_id, l.dedupe_key, l.status])).toEqual([
      [STUDENT, `N-04:${STUDENT}:material-1`, "sent"],
      [PARENT, `N-04:${PARENT}:material-1`, "sent"],
    ]);
  });

  test("리포트 자료는 항목 이름을 넣고 받은 id 의 행만 보낸다", async () => {
    await sendPremiumNotifications(client(), ["n3"]);

    expect(sent()).toHaveLength(1);
    expect(sent()[0]?.get("message_1")).toContain(
      "김하늘 학생의 수시카드 자료가 등록되었습니다.",
    );
  });

  test("같은 행을 두 번 불러도 벤더 호출은 한 번이다", async () => {
    await sendPremiumNotifications(client(), ["n1"]);
    await sendPremiumNotifications(client(), ["n1"]);

    expect(outbound.fetch).toHaveBeenCalledTimes(1);
  });

  test("템플릿 코드가 비면 벤더 호출도 발송 이력도 없다", async () => {
    vi.stubEnv("ALIGO_TPL_PREMIUM_GUIDE", "");

    await sendPremiumNotifications(client(), ["n1", "n2"]);

    expect(outbound.fetch).not.toHaveBeenCalled();
    expect(logs).toEqual([]);
  });

  test("받는 사람의 휴대폰이 없으면 보내지 않고 번호가 없다는 실패 이력을 남긴다", async () => {
    db.tables.profiles = [{ id: STUDENT, name: "김하늘", phone: null }];

    await sendPremiumNotifications(client(), ["n2"]);

    expect(outbound.fetch).not.toHaveBeenCalled();
    expect(logs).toMatchObject([
      {
        profile_id: PARENT,
        phone: "",
        status: "failed",
        provider_message: "휴대폰 번호 없음",
        dedupe_key: `N-04:${PARENT}:material-1`,
      },
    ]);
  });

  test("변수가 비면 보내지 않고 실패 이력만 남긴다", async () => {
    db.tables.profiles = [{ id: STUDENT, name: null, phone: "01000000001" }];

    await sendPremiumNotifications(client(), ["n1"]);

    expect(outbound.fetch).not.toHaveBeenCalled();
    expect(logs.map((l) => l.status)).toEqual(["failed"]);
  });

  test("벤더 응답 시간 초과는 거절과 달리 보냈을 수 있음으로 남긴다", async () => {
    outbound.fetch.mockRejectedValue(
      new DOMException("aborted due to timeout", "TimeoutError"),
    );

    await sendPremiumNotifications(client(), ["n1"]);

    expect(logs).toMatchObject([
      {
        status: "failed",
        provider_code: null,
        provider_message: "벤더 응답 시간 초과, 보냈을 수 있음",
      },
    ]);
  });

  test("벤더가 실패해도 던지지 않고 실패 이력을 남긴다", async () => {
    outbound.fetch.mockRejectedValue(new Error("network down"));

    await expect(
      sendPremiumNotifications(client(), ["n1"]),
    ).resolves.toBeUndefined();

    expect(logs.map((l) => l.status)).toEqual(["failed"]);
  });

  test("알림 행을 읽지 못해도 던지지 않고 이름과 번호 없이 기록한다", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      from: () => {
        throw new Error("김하늘 01000000001");
      },
    } as never;

    await expect(
      sendPremiumNotifications(broken, ["n1"]),
    ).resolves.toBeUndefined();

    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/김하늘|01000000001/);
    expect(errors).toHaveBeenCalledTimes(1);
  });
});

test("한 행을 읽지 못해도 다른 행은 보내고, 모두 끝난 뒤에 돌아온다", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  outbound.fetch.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { status: 200, text: async () => JSON.stringify({ code: 0 }) };
  });
  const base = client() as { from: (table: string) => unknown };
  // 학생 행의 휴대폰 읽기만 실패한다.
  const broken = {
    from: (table: string) => {
      if (table === "premium_designations") throw new Error("01000000009");
      return base.from(table);
    },
  } as never;

  await sendPremiumNotifications(broken, ["n1", "n2"]);

  expect(logs.map((l) => [l.profile_id, l.status])).toEqual([[PARENT, "sent"]]);
  expect(errors).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(errors.mock.calls)).not.toMatch(/김|0100000000/);
});

test("상담 요청(N-07)은 컨설턴트에게는 선생님 휴대폰, 본사 관리자에게는 회원 휴대폰으로 보낸다", async () => {
  await sendPremiumNotifications(client(), ["n4", "n5"]);

  expect(sent().map((p) => p.get("receiver_1"))).toEqual([
    "01000000003",
    "01000000004",
  ]);
  expect(sent()[0]?.get("message_1")).toBe(
    ALIMTALK_TEMPLATES.premiumConsult.build({
      학생명: "김하늘",
      상담항목: "재등록",
    }),
  );
  expect(sent()[0]?.get("button_1")).toBeNull();
});

test("지정(N-01)은 그 지정의 행에만 보내고 기간을 달력 날짜로 쓴다", async () => {
  await sendDesignationNotifications(client(), "designation-1");
  await sendDesignationNotifications(client(), "other-designation");

  expect(sent().map((p) => p.get("receiver_1"))).toEqual([
    "01000000009",
    "01000000002",
  ]);
  expect(sent()[0]?.get("message_1")).toBe(
    ALIMTALK_TEMPLATES.premiumDesignated.build({
      학생명: "김하늘",
      시작일: "2027년 1월 5일",
      종료일: "2027년 12월 31일",
    }),
  );
});

test("반 변경(N-13)은 보낸 버전의 변경 행에만 새 컨설턴트 이름으로 보낸다", async () => {
  const change = {
    studentId: STUDENT,
    tenantId: "premium-1",
    schoolYear: 2026,
    toClassId: "class-B",
  };

  await sendConsultantChangeNotifications(client(), {
    ...change,
    baseVersion: 4,
  });
  expect(outbound.fetch).not.toHaveBeenCalled();

  await sendConsultantChangeNotifications(client(), {
    ...change,
    baseVersion: 3,
  });
  expect(sent().map((p) => p.get("message_1"))).toEqual([
    ALIMTALK_TEMPLATES.premiumConsultantChanged.build({
      학생명: "김하늘",
      컨설턴트명: "박담임",
    }),
  ]);
  expect(logs.map((l) => l.dedupe_key)).toEqual([`N-13:${STUDENT}:change-1`]);
});
