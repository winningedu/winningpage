// defineHandler(auth:"console", errorShape:"problem") 와 Hono consoleAuth 미들웨어가 같은 입력에 같은 응답을 내는지 본다.
// 비교: status, problem 바디 글자(키 순서 포함), Content-Type, 401 에도 실리는 Cache-Control, 요청 로그 한 줄(userId 포함).
// 다른 점은 405 의 Allow 헤더 하나다(새로 붙인다, RFC 9110 15.5.6).

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeAdmin, createKitState } from "../console/consoleTestKit.js";
import type { KitState } from "../console/types.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  configError: null as unknown,
}));

vi.mock("../supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: (error: unknown) => error === kit.configError,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { defineHandler } from "../handler.js";
import { type ConsoleRouteOptions, consoleAuth } from "./console.js";
import { consoleFactory } from "./factory.js";
import { methodNotAllowed } from "./problem.js";
import { createRootApp } from "./root.js";

const PATH = "/api/demo";
const unhandledMessage = "데모를 처리하지 못했어요.";
const logLabel = "[demo]";
const headers = { "Cache-Control": "no-store" };

type Flags = Pick<
  ConsoleRouteOptions,
  "consoleRole" | "allowMustChange" | "allowReadOnlyProxy"
>;

// 라우트마다 바꾸는 동작. 두 쪽 핸들러가 같은 함수를 부른다.
let behavior: (input: {
  timeZone: string | undefined;
  actor: unknown;
}) => unknown = () => ({ ok: 1 });

function oldRoute(flags: Flags) {
  return defineHandler({
    methods: ["GET", "POST"],
    auth: "console",
    errorShape: "problem",
    unhandledMessage,
    logLabel,
    headers,
    ...flags,
    handler: async (_req, res, ctx) => {
      res
        .status(200)
        .json(await behavior({ timeZone: ctx.timeZone, actor: ctx.console }));
    },
  });
}

function newApp(flags: Flags) {
  const guard = consoleAuth({ unhandledMessage, logLabel, headers, ...flags });
  const run = async (c: {
    var: { timeZone: string | undefined; consoleActor: unknown };
  }) => behavior({ timeZone: c.var.timeZone, actor: c.var.consoleActor });
  return createRootApp().route(
    PATH,
    consoleFactory
      .createApp()
      .get("/", guard, async (c) => c.json((await run(c)) as object))
      .post("/", guard, async (c) => c.json((await run(c)) as object))
      .all("/", methodNotAllowed("GET", "POST")),
  );
}

const BASE_HEADERS = {
  authorization: "Bearer user-token",
  "x-vercel-id": "icn1::demo",
};

interface Outcome {
  status: number;
  body: string;
  contentType: string | undefined;
  cacheControl: string | undefined;
  log: Record<string, unknown> | undefined;
}

function captureLog(): () => Record<string, unknown> | undefined {
  const spy = vi.spyOn(console, "log").mockImplementation(() => {});
  return () => {
    const line = spy.mock.calls
      .map((args) => String(args[0]))
      .find((text) => text.startsWith('{"requestId"'));
    spy.mockRestore();
    if (!line) return undefined;
    const parsed = JSON.parse(line) as Record<string, unknown>;
    // 걸린 시간만 매번 다르다. 키 자리는 남긴다.
    return { ...parsed, durationMs: typeof parsed.durationMs };
  };
}

interface Call {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  flags?: Flags;
}

async function callOld(call: Call): Promise<Outcome> {
  const listeners: (() => void)[] = [];
  const out = { body: "", headers: {} as Record<string, string> };
  const req = {
    method: call.method ?? "GET",
    url: PATH,
    headers: { ...BASE_HEADERS, ...call.headers },
    query: {},
    body: undefined,
  };
  const finish = () => {
    for (const listener of listeners) listener();
  };
  const res = {
    req,
    statusCode: 200,
    on(event: string, listener: () => void) {
      if (event === "finish") listeners.push(listener);
    },
    setHeader(key: string, value: string) {
      out.headers[key.toLowerCase()] = value;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    // Vercel res.json 과 같은 헤더를 붙인다.
    json(payload: unknown) {
      out.headers["content-type"] ??= "application/json; charset=utf-8";
      out.body = JSON.stringify(payload);
      finish();
      return res;
    },
    end(payload?: string) {
      out.body = payload ?? "";
      finish();
      return res;
    },
  };
  const readLog = captureLog();
  await oldRoute(call.flags ?? {})(
    req as unknown as VercelRequest,
    res as unknown as VercelResponse,
  );
  return {
    status: res.statusCode,
    body: out.body,
    contentType: out.headers["content-type"],
    cacheControl: out.headers["cache-control"],
    log: readLog(),
  };
}

async function callNew(call: Call): Promise<Outcome> {
  const readLog = captureLog();
  const response = await newApp(call.flags ?? {}).request(PATH, {
    method: call.method ?? "GET",
    headers: { ...BASE_HEADERS, ...call.headers },
  });
  return {
    status: response.status,
    body: await response.text(),
    contentType: response.headers.get("content-type") ?? undefined,
    cacheControl: response.headers.get("cache-control") ?? undefined,
    log: readLog(),
  };
}

// 두 쪽 모두 새 상태에서 부른다. setup 은 상태를 고친다(행위자, 사용자).
const expectSame = async (
  call: Call,
  status: number,
  setup: (state: KitState) => void = () => {},
) => {
  kit.state = createKitState();
  setup(kit.state);
  const before = await callOld(call);
  kit.state = createKitState();
  setup(kit.state);
  const after = await callNew(call);
  expect(after).toEqual(before);
  expect(before.status).toBe(status);
  return before;
};

const codeOf = (outcome: Outcome) =>
  (JSON.parse(outcome.body) as { code?: unknown }).code;

const homeroom = (state: KitState) => {
  state.actor = {
    kind: "homeroom",
    tenant_id: "tenant-1",
    teacher_id: "teacher-1",
    class_ids: ["class-1"],
    proxy_session_id: null,
    must_change_password: false,
  };
  state.rows.teachers = () => ({ login_id: "T1" });
};

const proxy = (reason: string) => (state: KitState) => {
  state.actor = {
    kind: "hq_proxy",
    tenant_id: "tenant-1",
    teacher_id: null,
    class_ids: [],
    proxy_session_id: "session-1",
    must_change_password: false,
  };
  state.rows.proxy_sessions = () => ({ reason });
};

beforeEach(() => {
  behavior = () => ({ ok: 1 });
  kit.configError = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("consoleAuth 와 defineHandler(auth:console) 동등성", () => {
  test("학교 관리자는 통과하고 핸들러가 같은 행위자를 받는다", async () => {
    behavior = ({ actor }) => ({ actor });
    const before = await expectSame({}, 200);
    expect(JSON.parse(before.body)).toMatchObject({
      actor: { kind: "school_admin", tenantId: "tenant-1" },
    });
  });

  test("토큰이 없으면 같은 401 이고 Cache-Control 이 실린다", async () => {
    const before = await expectSame({ headers: { authorization: "" } }, 401);
    expect(codeOf(before)).toBe("UNAUTHENTICATED");
    expect(before.cacheControl).toBe("no-store");
  });

  test("사용자 조회가 실패하면 같은 401 이다", async () => {
    await expectSame({}, 401, (state) => {
      state.user = null;
    });
  });

  test("콘솔 행위자가 아니면 같은 403 NOT_CONSOLE 이다", async () => {
    const before = await expectSame({}, 403, (state) => {
      state.actor = { ...state.actor, kind: "none" };
    });
    expect(codeOf(before)).toBe("NOT_CONSOLE");
  });

  test("임시 비밀번호 상태는 같은 403 MUST_CHANGE_PASSWORD 이고 allowMustChange 면 통과한다", async () => {
    const mustChange = (state: KitState) => {
      state.actor = { ...state.actor, must_change_password: true };
    };
    const blocked = await expectSame({}, 403, mustChange);
    expect(codeOf(blocked)).toBe("MUST_CHANGE_PASSWORD");
    await expectSame({ flags: { allowMustChange: true } }, 200, mustChange);
  });

  test("schoolAdmin 전용 라우트는 담임을 같은 403 NOT_SCHOOL_ADMIN 으로 막고 대행은 통과한다", async () => {
    const flags: Flags = { consoleRole: "schoolAdmin" };
    const blocked = await expectSame({ flags }, 403, homeroom);
    expect(codeOf(blocked)).toBe("NOT_SCHOOL_ADMIN");
    await expectSame({ flags }, 200, proxy("roster_proxy"));
    await expectSame({ flags }, 200);
  });

  test("읽기 전용 대행의 쓰기는 같은 403 READ_ONLY_PROXY 이고 읽기와 allowReadOnlyProxy 는 통과한다", async () => {
    const readOnly = proxy("read_only");
    const blocked = await expectSame({ method: "POST" }, 403, readOnly);
    expect(codeOf(blocked)).toBe("READ_ONLY_PROXY");
    await expectSame({ method: "GET" }, 200, readOnly);
    await expectSame(
      { method: "POST", flags: { allowReadOnlyProxy: true } },
      200,
      readOnly,
    );
    await expectSame({ method: "POST" }, 200, proxy("roster_proxy"));
  });

  test("행위자 조회가 실패하면 같은 500 이다", async () => {
    await expectSame({}, 500, (state) => {
      state.actor = { ...state.actor, tenant_id: null };
    });
  });

  test("잘못된 X-Time-Zone 은 토큰이 있어도 없어도 같은 400 INVALID_TIME_ZONE 이다", async () => {
    const withToken = await expectSame(
      { headers: { "x-time-zone": "Mars/Base" } },
      400,
    );
    expect(codeOf(withToken)).toBe("INVALID_TIME_ZONE");
    await expectSame(
      { headers: { authorization: "", "x-time-zone": "Mars/Base" } },
      400,
    );
  });

  test("유효한 X-Time-Zone 은 핸들러에 같은 값으로 닿는다", async () => {
    behavior = ({ timeZone }) => ({ timeZone });
    const before = await expectSame(
      { headers: { "x-time-zone": "Asia/Seoul" } },
      200,
    );
    expect(JSON.parse(before.body)).toEqual({ timeZone: "Asia/Seoul" });
  });

  test("미처리 예외는 같은 500 이다", async () => {
    behavior = () => {
      throw new Error("db down");
    };
    const before = await expectSame({}, 500);
    expect(JSON.parse(before.body).detail).toBe(unhandledMessage);
  });

  test("Supabase 설정 오류는 같은 500 이다", async () => {
    const configError = new Error("config");
    kit.configError = configError;
    behavior = () => {
      throw configError;
    };
    await expectSame({}, 500);
  });
});
