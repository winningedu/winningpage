// POST /api/lookup-child: 학부모가 입력한 연결코드로 자녀를 미리보기한다. 검사 순서(인증, 회원유형, 형식, 한도), QA 차단, 사이트별 코드 명칭.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  // null 이면 kit.state 의 가짜를 쓰고, 값이 있으면 그 클라이언트를 쓴다(시작 순서를 보는 테스트용).
  client: null as unknown,
  schoolmentor: false,
}));

vi.mock("#api/_lib/site.js", async () => {
  const { SITES } = await import("@winning/core/sites/sites.js");
  return {
    isSchoolmentorSite: () => kit.schoolmentor,
    siteConfigOrClosed: () =>
      SITES[kit.schoolmentor ? "schoolmentor" : "winning"],
  };
});

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.client ?? createFakeAdmin(kit.state),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { lookupChild } from "#api/_routes/account/lookup-child.js";

const QA_MESSAGE = "QA 계정이라 이 기능은 작동하지 않아요.";
const AUTH = { authorization: "Bearer token" };

const app = createRootApp().route("/api/lookup-child", lookupChild);

const post = async (body: unknown, headers: Record<string, string> = AUTH) => {
  const res = await app.request("/api/lookup-child", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), res };
};

const lookup = (code = "ABCDEF") => post({ code });

function seed(qaProfileIds: string[]) {
  kit.state = createKitState();
  kit.state.user = { id: "parent-1", email: "p@t.local" };
  kit.state.rows.profiles = (filters) =>
    filters.id === "parent-1"
      ? { member_type: "parent" }
      : { name: "김자녀", school_name: "가온고", school_type: "high" };
  kit.state.rows.student_link_codes = () => ({ student_id: "child-1" });
  kit.state.rows.qa_accounts = (filters) =>
    qaProfileIds.includes(String(filters.profile_id))
      ? { profile_id: filters.profile_id }
      : null;
}

beforeEach(() => {
  kit.schoolmentor = false;
  kit.client = null;
  vi.spyOn(console, "log").mockImplementation(() => {});
  seed([]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/lookup-child: 응답", () => {
  test("학부모가 코드로 조회하면 자녀 정보와 already_linked 를 돌려준다(ok 필드는 없다)", async () => {
    const r = await lookup();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      child: {
        name: "김자녀",
        school: "가온고",
        school_type: "high",
        grade: null,
      },
      already_linked: false,
    });
  });

  test("코드는 소문자 입력도 대문자로 받아 조회하고 성공 이력을 남긴다", async () => {
    const r = await post(
      { code: " abcdef " },
      { ...AUTH, "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    );

    expect(r.status).toBe(200);
    expect(kit.state.inserts).toEqual([
      {
        table: "link_code_lookups",
        row: {
          actor_id: "parent-1",
          code: "ABCDEF",
          found: true,
          request_ip: "1.2.3.4",
        },
      },
    ]);
  });

  test("이미 승인된 보호자가 있으면 already_linked 가 true 다", async () => {
    kit.state.rows.parent_child_links = () => [{ id: "link-1" }];

    const r = await lookup();

    expect(r.body).toMatchObject({ already_linked: true });
  });

  test("없는 코드는 404 link_code_not_found 이고 실패 이력을 남긴다", async () => {
    kit.state.rows.student_link_codes = () => null;

    const r = await lookup();

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({
      detail: "일치하는 연결코드가 없습니다.",
      code: "link_code_not_found",
    });
    expect(kit.state.inserts[0]?.row).toMatchObject({ found: false });
  });

  test("POST 가 아니면 405 이다", async () => {
    const res = await app.request("/api/lookup-child", { headers: AUTH });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});

describe("POST /api/lookup-child: 검사 순서", () => {
  test("토큰이 없으면 401 not_authenticated 이고 아무것도 읽지 않는다", async () => {
    const r = await post({ code: "ABCDEF" }, {});

    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      detail: "로그인이 필요합니다.",
      code: "not_authenticated",
    });
    expect(kit.state.reads).toEqual([]);
  });

  test("토큰이 무효면 401 이고 만료 문구를 쓴다", async () => {
    kit.state.user = null;

    const r = await lookup();

    expect(r.status).toBe(401);
    expect(r.body).toMatchObject({
      detail: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
      code: "not_authenticated",
    });
  });

  test("학부모가 아니면 형식이 틀려도 403 not_a_parent 가 먼저다", async () => {
    kit.state.rows.profiles = () => ({ member_type: "student" });

    const r = await lookup("abc");

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      detail: "학부모 회원만 이용할 수 있습니다.",
      code: "not_a_parent",
    });
  });

  test("코드가 비었거나 6자리가 아니면 로그인 확인 뒤 400 invalid_code_format 이다", async () => {
    const r = await post({});

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      detail: "연결코드 6자리를 정확히 입력해 주세요.",
      code: "invalid_code_format",
    });
  });

  test("실패 조회가 10회 이상이면 429 too_many_failed_lookups 이고 전체 횟수 사유보다 먼저다", async () => {
    kit.state.rows.link_code_lookups = (filters) =>
      filters.found === false ? Array(10).fill({}) : Array(30).fill({});

    const r = await lookup();

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      detail: "조회 실패가 많습니다. 잠시 후 다시 시도해 주세요.",
      code: "too_many_failed_lookups",
    });
    expect(kit.state.inserts).toEqual([]);
  });

  test("전체 조회가 30회 이상이면 429 too_many_lookups 이다", async () => {
    kit.state.rows.link_code_lookups = (filters) =>
      filters.found === false ? [] : Array(30).fill({});

    const r = await lookup();

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      detail: "조회 횟수가 많습니다. 잠시 후 다시 시도해 주세요.",
      code: "too_many_lookups",
    });
  });
});

describe("POST /api/lookup-child: QA 계정", () => {
  test("QA 학부모가 QA 계정이 아닌 자녀를 조회하면 403 이고 자녀 정보를 싣지 않는다", async () => {
    seed(["parent-1"]);

    const r = await lookup();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "QA_ACCOUNT_RESTRICTED",
      detail: QA_MESSAGE,
    });
    expect(JSON.stringify(r.body)).not.toContain("김자녀");
  });

  test("QA 학부모가 QA 자녀를 조회하면 통과한다", async () => {
    seed(["parent-1", "child-1"]);

    const r = await lookup();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ child: { name: "김자녀" } });
  });

  test("QA 가 아닌 학부모는 그대로 조회한다", async () => {
    const r = await lookup();

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ child: { name: "김자녀" } });
  });
});

describe("POST /api/lookup-child: 코드 명칭은 사이트를 따른다", () => {
  test("스쿨멘토는 학생 고유코드, 위닝은 연결코드로 형식 오류를 안내한다", async () => {
    kit.schoolmentor = true;
    const sm = await lookup("abc");
    expect(sm.status).toBe(400);
    expect(sm.body).toMatchObject({
      code: "invalid_code_format",
      detail: "학생 고유코드 6자리를 정확히 입력해 주세요.",
    });

    kit.schoolmentor = false;
    const win = await lookup("abc");
    expect(win.body).toMatchObject({
      detail: "연결코드 6자리를 정확히 입력해 주세요.",
    });
  });

  test("스쿨멘토는 학생 고유코드, 위닝은 연결코드로 없는 코드를 안내한다", async () => {
    kit.state.rows.student_link_codes = () => null;

    kit.schoolmentor = true;
    const sm = await lookup();
    expect(sm.status).toBe(404);
    expect(sm.body).toMatchObject({
      code: "link_code_not_found",
      detail: "일치하는 학생 고유코드가 없습니다.",
    });

    kit.schoolmentor = false;
    const win = await lookup();
    expect(win.body).toMatchObject({
      detail: "일치하는 연결코드가 없습니다.",
    });
  });

  test("스쿨멘토는 학생 고유코드, 위닝은 연결코드로 조회 오류를 안내한다", async () => {
    kit.state.rows.student_link_codes = () => {
      throw new Error("boom");
    };
    vi.spyOn(console, "error").mockImplementation(() => {});

    kit.schoolmentor = true;
    const sm = await lookup();
    expect(sm.status).toBe(500);
    expect(sm.body).toMatchObject({
      code: "unknown",
      detail: "학생 고유코드 조회 중 오류가 발생했습니다.",
    });

    kit.schoolmentor = false;
    const win = await lookup();
    expect(win.body).toMatchObject({
      detail: "연결코드 조회 중 오류가 발생했습니다.",
    });
  });
});

// 읽기를 서로 기다리지 않고 함께 시작하되, 결과를 보는 순서(그래서 오류 우선순위)는 옛 순서 그대로다.
type Reply = { data?: unknown; error?: unknown; count?: number };
type Gate = {
  promise: Promise<Reply>;
  resolve: (r: Reply) => void;
  reject: (e: unknown) => void;
};

function gate(): Gate {
  let resolve: (r: Reply) => void = () => {};
  let reject: (e: unknown) => void = () => {};
  const promise = new Promise<Reply>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const DEFAULT_REPLIES: Record<string, Reply> = {
  "profiles:parent-1": { data: { member_type: "parent" } },
  "profiles:child-1": {
    data: { name: "김자녀", school_name: "가온고", school_type: "high" },
  },
  student_link_codes: { data: { student_id: "child-1" } },
  "lookups:failed": { count: 0 },
  "lookups:all": { count: 0 },
  "lookups:insert": {},
  "qa:parent-1": { data: false },
  "qa:child-1": { data: false },
  links: { count: 0 },
};

// replies 에 gate 를 주면 그 읽기는 풀어 줄 때까지 끝나지 않는다. starts 는 읽기를 시작한 순서다.
function gatedAdmin(replies: Record<string, Gate>) {
  const starts: string[] = [];
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: "parent-1" } },
        error: null,
      }),
    },
    // QA 판정(fn_is_qa_account)은 대상 계정마다 qa:<id> 로 센다.
    rpc: (_name: string, args: { p_profile_id: string }) => {
      const name = `qa:${args.p_profile_id}`;
      starts.push(name);
      const held = replies[name];
      return held ? held.promise : Promise.resolve(DEFAULT_REPLIES[name] ?? {});
    },
    from: (table: string) => {
      const eq: Record<string, unknown> = {};
      let inserting = false;
      const label = () => {
        if (table === "link_code_lookups") {
          if (inserting) return "lookups:insert";
          return eq.found === false ? "lookups:failed" : "lookups:all";
        }
        if (table === "profiles") return `profiles:${eq.id}`;
        if (table === "parent_child_links") return "links";
        return table;
      };
      const run = (): Promise<Reply> => {
        const name = label();
        starts.push(name);
        const held = replies[name];
        return held
          ? held.promise
          : Promise.resolve(DEFAULT_REPLIES[name] ?? {});
      };
      // await 로 바로 읽는 쿼리 빌더처럼 동작해야 해서 Proxy 로 then 을 건다(adminRoute.testkit 과 같은 방식).
      const query: object = new Proxy(
        {},
        {
          get(_target, prop) {
            if (prop === "then") {
              return (
                resolve: (r: Reply) => unknown,
                reject: (e: unknown) => unknown,
              ) => run().then(resolve, reject);
            }
            if (prop === "eq") {
              return (column: string, value: unknown) => {
                eq[column] = value;
                return query;
              };
            }
            if (prop === "maybeSingle") return run;
            if (prop === "insert") {
              return () => {
                inserting = true;
                return run();
              };
            }
            return () => query;
          },
        },
      );
      return query;
    },
  };
  return { starts, client };
}

describe("POST /api/lookup-child: 읽기 시작 시점", () => {
  test("실패 횟수와 전체 횟수는 함께 시작하고, 실패 한도가 먼저 응답을 정하면 전체 읽기 오류는 쓰지 않는다", async () => {
    const failed = gate();
    const all = gate();
    const { starts, client } = gatedAdmin({
      "lookups:failed": failed,
      "lookups:all": all,
    });
    kit.client = client;

    const pending = lookup();
    await vi.waitFor(() =>
      expect(starts).toEqual(
        expect.arrayContaining(["lookups:failed", "lookups:all"]),
      ),
    );
    expect(starts).not.toContain("student_link_codes");

    all.reject(new Error("count down"));
    failed.resolve({ count: 10 });

    const r = await pending;
    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ code: "too_many_failed_lookups" });
    expect(starts).not.toContain("student_link_codes");
  });

  test("실패 횟수 읽기가 실패하면 500 unknown 이다", async () => {
    const failed = gate();
    const all = gate();
    const { client } = gatedAdmin({
      "lookups:failed": failed,
      "lookups:all": all,
    });
    kit.client = client;
    vi.spyOn(console, "error").mockImplementation(() => {});

    const pending = lookup();
    failed.resolve({ error: new Error("count down") });
    all.resolve({ count: 0 });

    const r = await pending;
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "unknown" });
  });

  describe("자녀 정보 읽기", () => {
    const names = ["qa:parent-1", "qa:child-1", "profiles:child-1", "links"];

    function startAll() {
      const held = {
        "qa:parent-1": gate(),
        "qa:child-1": gate(),
        "profiles:child-1": gate(),
        links: gate(),
      };
      const admin = gatedAdmin(held);
      kit.client = admin.client;
      const pending = lookup();
      return { held, starts: admin.starts, pending };
    }

    test("QA 두 번 확인, 자녀 프로필, 연결 수는 함께 시작한다", async () => {
      const { held, starts, pending } = startAll();

      await vi.waitFor(() =>
        expect(starts).toEqual(expect.arrayContaining(names)),
      );

      held["qa:parent-1"].resolve({ data: false });
      held["qa:child-1"].resolve({ data: false });
      held["profiles:child-1"].resolve(
        DEFAULT_REPLIES["profiles:child-1"] ?? {},
      );
      held.links.resolve({ count: 1 });

      const r = await pending;
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({
        child: { name: "김자녀" },
        already_linked: true,
      });
    });

    test("QA 학부모가 QA 가 아닌 자녀를 보면 프로필 읽기가 실패해도 403 이다", async () => {
      const { held, starts, pending } = startAll();
      await vi.waitFor(() =>
        expect(starts).toEqual(expect.arrayContaining(names)),
      );

      held["profiles:child-1"].reject(new Error("profiles down"));
      held.links.resolve({ count: 0 });
      held["qa:child-1"].resolve({ data: false });
      held["qa:parent-1"].resolve({ data: true });

      const r = await pending;
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ code: "QA_ACCOUNT_RESTRICTED" });
    });

    test("QA 학부모가 아니면 자녀의 QA 확인이 실패해도 쓰지 않는다", async () => {
      const { held, starts, pending } = startAll();
      await vi.waitFor(() =>
        expect(starts).toEqual(expect.arrayContaining(names)),
      );

      held["qa:child-1"].reject(new Error("qa down"));
      held["qa:parent-1"].resolve({ data: false });
      held["profiles:child-1"].resolve(
        DEFAULT_REPLIES["profiles:child-1"] ?? {},
      );
      held.links.resolve({ count: 0 });

      const r = await pending;
      expect(r.status).toBe(200);
    });

    test("프로필 읽기 오류는 연결 수 읽기 오류보다 먼저 500 이 된다", async () => {
      const { held, starts, pending } = startAll();
      vi.spyOn(console, "error").mockImplementation(() => {});
      await vi.waitFor(() =>
        expect(starts).toEqual(expect.arrayContaining(names)),
      );

      held.links.resolve({ error: new Error("links down") });
      held["profiles:child-1"].resolve({ error: new Error("profiles down") });
      held["qa:child-1"].resolve({ data: false });
      held["qa:parent-1"].resolve({ data: false });

      const r = await pending;
      expect(r.status).toBe(500);
      expect(vi.mocked(console.error).mock.calls[0]?.[1]).toMatchObject({
        message: "profiles down",
      });
    });
  });
});
