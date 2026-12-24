// GET /api/cron/premium-ending: 이용 종료 30일 전과 7일 전 예고(N-03). 벤더 호출은 가짜다.

import { localDateTimeIn } from "@winning/core/time/localDateTime.js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const kit = vi.hoisted(() => ({
  db: null as unknown as { from: unknown; rpc: unknown },
  fetch: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.db,
}));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: kit.fetch }));

import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";
import { ALIMTALK_TEMPLATES } from "#api/_lib/messaging/alimtalkTemplates.js";
import handler from "#api/cron/premium-ending.js";

type Row = Record<string, unknown>;

const STUDENT = "student-1";
const PARENT = "parent-1";

let db: FakeDb;

const rows = (table: string) => db.tables[table] ?? [];

/** fn_premium_notify 처럼 사건 키가 새로 들어간 때만 id 를 준다. */
function notify(args: Row) {
  const key = `${args.p_notification_id}:${args.p_recipient}:${args.p_event}`;
  if (rows("premium_notifications").some((r) => r.event_key === key)) {
    return null;
  }
  const id = `n${rows("premium_notifications").length + 1}`;
  rows("premium_notifications").push({
    id,
    recipient_id: args.p_recipient,
    student_id: args.p_student,
    designation_id: rows("premium_designations").find(
      (d) => d.student_id === args.p_student && !d.released_at,
    )?.id,
    notification_id: args.p_notification_id,
    content: args.p_content,
    event_key: key,
  });
  return id;
}

/** 행 가짜에 발송 이력 insert 와, 1000행에서 잘리는 range 를 더한다. */
function client() {
  const fake = createFakeSupabase(db);
  return {
    ...fake,
    from: (table: string) => {
      const query = fake.from(table);
      const order = query.order.bind(query);
      const run = query.then.bind(query);
      let page = [0, 999];
      return Object.assign(query, {
        order: (col: string) => order(col, { ascending: true }),
        range(from: number, to: number) {
          page = [from, Math.min(to, from + 999)];
          return this;
        },
        // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더 thenable 모킹
        then: (done: (v: unknown) => unknown, fail?: (e: unknown) => unknown) =>
          run((result) =>
            Array.isArray(result.data)
              ? {
                  ...result,
                  data: result.data.slice(page[0], (page[1] ?? 999) + 1),
                }
              : result,
          ).then(done, fail),
        insert: (row: Row) => {
          rows(table).push(row);
          return {
            select: () => ({
              maybeSingle: async () => ({ data: { id: 1 }, error: null }),
            }),
          };
        },
      });
    },
  };
}

const designation = (extra: Row = {}) => ({
  id: "designation-1",
  student_id: STUDENT,
  contract_parent_id: PARENT,
  start_date: "2027-01-05",
  end_date: "2027-12-31",
  time_zone: "Asia/Seoul",
  phone: "01000000009",
  released_at: null,
  ...extra,
});

async function run(at: string) {
  vi.setSystemTime(new Date(at));
  const res = await handler.fetch(
    new Request("https://example.test/api/cron/premium-ending", {
      headers: { authorization: "Bearer cron-secret" },
    }),
  );
  return { status: res.status, body: (await res.json()) as unknown };
}

/** 벤더가 받은 요청 값. */
const sent = () =>
  kit.fetch.mock.calls.map(
    ([, init]) => new URLSearchParams(init.body as string),
  );

beforeEach(() => {
  db = createFakeDb({
    tables: {
      profiles: [
        { id: STUDENT, name: "김하늘", phone: "01000000001" },
        { id: PARENT, name: "김부모", phone: "01000000002" },
      ],
      parent_child_links: [
        { parent_id: PARENT, student_id: STUDENT, status: "approved" },
      ],
      premium_designations: [designation()],
      premium_notifications: [],
      alimtalk_send_logs: [],
    },
    rpcs: { fn_premium_notify: notify },
  });
  kit.db = client();
  kit.fetch.mockReset().mockResolvedValue({
    status: 200,
    text: async () => JSON.stringify({ code: 0, info: { mid: "1" } }),
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.stubEnv("SITE", "winning");
  vi.stubEnv("ALIGO_CHANNEL", "");
  vi.stubEnv("ALIGO_DRY_RUN", "");
  vi.stubEnv("ALIGO_SENDER_KEY", "sender-key");
  vi.stubEnv("ALIGO_TPL_PREMIUM_PERIOD_ENDING", "tpl-ending");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("종료 30일 전 10시에 학생과 계약 학부모에게 알림 행을 넣고 보낸다", async () => {
  // 2027-12-01 10:00 (Asia/Seoul)
  const r = await run("2027-12-01T01:00:00Z");

  expect(r).toEqual({ status: 200, body: { notified: 2 } });
  const message = ALIMTALK_TEMPLATES.premiumEnding.build({
    학생명: "김하늘",
    남은일수: "30",
    종료일: "2027년 12월 31일",
  });
  expect(sent().map((p) => [p.get("receiver_1"), p.get("message_1")])).toEqual([
    ["01000000009", message],
    ["01000000002", message],
  ]);
  expect(rows("premium_notifications").map((n) => n.content)).toEqual([
    "김하늘 학생의 위닝에듀 프리미엄 이용 기간이 30일 남았습니다.",
    "김하늘 학생의 위닝에듀 프리미엄 이용 기간이 30일 남았습니다.",
  ]);
  expect(rows("premium_notifications").map((n) => n.event_key)).toEqual([
    `N-03:${STUDENT}:designation-1_2027-12-31_30`,
    `N-03:${PARENT}:designation-1_2027-12-31_30`,
  ]);
});

test("학생 이름이 없으면 알림 내용에 null 대신 이름 없이 쓴다", async () => {
  Object.assign(rows("profiles")[0] ?? {}, { name: null });

  await run("2027-12-01T01:00:00Z");

  expect(rows("premium_notifications")[0]?.content).toBe(
    "학생의 위닝에듀 프리미엄 이용 기간이 30일 남았습니다.",
  );
});

test("종료 7일 전에도 7일로 다시 알린다", async () => {
  // 2027-12-24 10:00 (Asia/Seoul)
  const r = await run("2027-12-24T01:00:00Z");

  expect(r.body).toEqual({ notified: 2 });
  expect(sent()[0]?.get("message_1")).toBe(
    ALIMTALK_TEMPLATES.premiumEnding.build({
      학생명: "김하늘",
      남은일수: "7",
      종료일: "2027년 12월 31일",
    }),
  );
});

test.each([
  ["31일 전", "2027-11-30T01:00:00Z"],
  ["29일 전", "2027-12-02T01:00:00Z"],
  ["8일 전", "2027-12-23T01:00:00Z"],
  ["6일 전", "2027-12-25T01:00:00Z"],
  ["종료일 당일", "2027-12-31T01:00:00Z"],
])("%s에는 알리지 않는다", async (_name, at) => {
  expect((await run(at)).body).toEqual({ notified: 0 });
  expect(rows("premium_notifications")).toEqual([]);
});

/** 현지 날짜 day 의 앞뒤를 1시간 간격으로 모두 돌려, 알림이 나간 현지 시각을 모은다. */
async function runHourly(day: string, zone: string) {
  const start = Date.parse(`${day}T00:00:00Z`) - 24 * 3_600_000;
  const notifiedAt: string[] = [];
  for (let hour = 0; hour < 72; hour++) {
    const at = new Date(start + hour * 3_600_000).toISOString();
    const { body } = await run(at);
    if ((body as { notified: number }).notified > 0) {
      notifiedAt.push(localDateTimeIn(at, zone));
    }
  }
  return notifiedAt;
}

test.each([
  ["Asia/Seoul", "2027-12-31", "2027-12-01", "10:00"],
  ["America/New_York", "2027-12-31", "2027-12-01", "10:00"],
  ["Asia/Kolkata", "2027-12-31", "2027-12-01", "10:30"],
  ["Asia/Kathmandu", "2027-12-31", "2027-12-01", "10:45"],
  // 여름 시간이 시작하는 날과 끝나는 날.
  ["America/New_York", "2027-04-13", "2027-03-14", "10:00"],
  ["America/New_York", "2027-11-14", "2027-11-07", "10:00"],
])(
  "%s 종료일 %s 는 %s 현지 10시대에 한 번만 알린다",
  async (zone, endDate, day, time) => {
    db.tables.premium_designations = [
      designation({ time_zone: zone, end_date: endDate }),
    ];

    expect(await runHourly(day, zone)).toEqual([`${day}T${time}`]);
    expect(kit.fetch).toHaveBeenCalledTimes(2);
  },
);

test("10시대 실행이 빠지면 같은 날 다음 실행이 따라잡는다", async () => {
  // 2027-12-01 23:00 (Asia/Seoul)
  expect((await run("2027-12-01T14:00:00Z")).body).toEqual({ notified: 2 });
});

test("그날이 지나면 보내지 않는다", async () => {
  // 2027-12-02 00:00 (Asia/Seoul)
  expect((await run("2027-12-01T15:00:00Z")).body).toEqual({ notified: 0 });
});

test("종료일을 늘리면 새 날짜로 다시 알린다", async () => {
  await run("2027-12-01T01:00:00Z");
  db.tables.premium_designations = [designation({ end_date: "2028-01-30" })];

  // 2027-12-31 10:00 (Asia/Seoul), 늘린 종료일의 30일 전
  expect((await run("2027-12-31T01:00:00Z")).body).toEqual({ notified: 2 });
  expect(sent()[2]?.get("message_1")).toContain("2028년 1월 30일");
});

test.each([
  ["해제된 지정", { released_at: "2027-11-01T00:00:00Z" }],
  ["아직 시작하지 않은 지정", { start_date: "2027-12-02" }],
])("%s에는 알리지 않는다", async (_name, extra) => {
  db.tables.premium_designations = [designation(extra)];

  expect((await run("2027-12-01T01:00:00Z")).body).toEqual({ notified: 0 });
});

test.each([
  ["연결이 승인 전이면", "pending", PARENT],
  ["계약 학부모가 없으면", "approved", null],
])("%s 학생에게만 알린다", async (_name, status, parent) => {
  db.tables.parent_child_links = [
    { parent_id: PARENT, student_id: STUDENT, status },
  ];
  db.tables.premium_designations = [
    designation({ contract_parent_id: parent }),
  ];

  expect((await run("2027-12-01T01:00:00Z")).body).toEqual({ notified: 1 });
  expect(sent().map((p) => p.get("receiver_1"))).toEqual(["01000000009"]);
});

test("선택 동의가 없어도 계약 학부모에게 알린다", async () => {
  db.tables.premium_designations = [
    designation({ parent_share_consent: false }),
  ];

  expect((await run("2027-12-01T01:00:00Z")).body).toEqual({ notified: 2 });
});

test("크론이 겹쳐 두 번 돌아도 벤더 호출은 받는 사람마다 한 번이다", async () => {
  vi.setSystemTime(new Date("2027-12-01T01:00:00Z"));
  const call = () =>
    handler.fetch(
      new Request("https://example.test/api/cron/premium-ending", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );

  await Promise.all([call(), call()]);

  expect(kit.fetch).toHaveBeenCalledTimes(2);
});

test("템플릿 코드가 비면 알림함에만 남는다", async () => {
  vi.stubEnv("ALIGO_TPL_PREMIUM_PERIOD_ENDING", "");

  expect((await run("2027-12-01T01:00:00Z")).body).toEqual({ notified: 2 });
  expect(kit.fetch).not.toHaveBeenCalled();
  expect(rows("alimtalk_send_logs")).toEqual([]);
});

test("벤더가 실패해도 크론은 성공이고 이력에 실패가 남는다", async () => {
  kit.fetch.mockRejectedValue(new Error("network down"));

  expect((await run("2027-12-01T01:00:00Z")).status).toBe(200);
  expect(rows("alimtalk_send_logs").map((l) => l.status)).toEqual([
    "failed",
    "failed",
  ]);
});

test("스쿨멘토 배포의 크론은 이 일을 하지 않는다", async () => {
  vi.stubEnv("SITE", "schoolmentor");

  expect(await run("2027-12-01T01:00:00Z")).toEqual({
    status: 200,
    body: { notified: 0 },
  });
  expect(rows("premium_notifications")).toEqual([]);
});

test("지정이 1000건을 넘어도 뒤의 지정까지 알린다", async () => {
  vi.stubEnv("ALIGO_TPL_PREMIUM_PERIOD_ENDING", "");
  db.tables.premium_designations = Array.from({ length: 1001 }, (_, i) =>
    designation({
      id: `d${String(i).padStart(4, "0")}`,
      contract_parent_id: null,
    }),
  );

  await run("2027-12-01T01:00:00Z");

  expect(rows("premium_notifications").at(-1)?.event_key).toContain("d1000");
});

test.each(["premium_designations", "profiles", "parent_child_links"])(
  "%s 을 읽지 못하면 500 이다",
  async (broken) => {
    const base = client();
    kit.db = {
      ...base,
      from: (table: string) => {
        if (table !== broken) return base.from(table);
        const failed = createFakeSupabase(createFakeDb()).from(table);
        return Object.assign(failed, {
          order: () => failed,
          range: async () => ({ data: null, error: { message: "down" } }),
          maybeSingle: async () => ({ data: null, error: { message: "down" } }),
        });
      },
    };

    expect((await run("2027-12-01T01:00:00Z")).status).toBe(500);
  },
);

test("한 알림 행을 넣지 못하면 500 이지만 새로 들어간 다른 행은 보낸다", async () => {
  db.rpcs.fn_premium_notify = (args) => {
    if (args.p_recipient === STUDENT) throw new Error("down");
    return notify(args);
  };

  expect((await run("2027-12-01T01:00:00Z")).status).toBe(500);
  expect(sent().map((p) => p.get("receiver_1"))).toEqual(["01000000002"]);
});

test("한 지정이 실패해도 뒤의 지정은 알린다", async () => {
  db.tables.profiles?.push({ id: "student-2", name: "이바다", phone: null });
  db.tables.premium_designations = [
    designation(),
    designation({
      id: "designation-2",
      student_id: "student-2",
      contract_parent_id: null,
      phone: "01000000008",
    }),
  ];
  db.rpcs.fn_premium_notify = (args) => {
    if (args.p_student === STUDENT) throw new Error("down");
    return notify(args);
  };

  expect((await run("2027-12-01T01:00:00Z")).status).toBe(500);
  expect(sent().map((p) => p.get("receiver_1"))).toEqual(["01000000008"]);
});
