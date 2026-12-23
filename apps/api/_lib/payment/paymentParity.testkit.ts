// 결제 라우트 네 개(confirm-payment, toss-webhook, request-enrollment, complete-refund)의 이전 핸들러와 Hono 라우트가 같은 일을 하는지 보는 시나리오 도구.
// 이전 핸들러의 실행 결과(상태, 바디, DB 쓰기와 RPC 인자, 토스 호출)는 recorded/*.json 에 남겨 두고, Hono 라우트는 같은 시나리오를 돌려
// 상태와 효과가 같고 바디가 시나리오의 next 표(이전 바디에서 새 바디로 가는 고정 매핑)와 같은지 본다. 테스트 파일에서만 import 한다.

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { expect, type vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

export interface RpcCall {
  name: string;
  args: Record<string, unknown>;
}

export interface TossCall {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

export interface UserClientCall {
  url: string;
  key: string;
  token: string;
  rpcs: RpcCall[];
}

/** 라우트가 DB 와 토스에 낸 요청. 멱등 키 RPC 와 보낸 금액(card_sent_amount) 기록은 새 라우트에만 있어 뺀다. */
export interface Effects {
  updates: KitState["updates"];
  rpcs: RpcCall[];
  toss: TossCall[];
  /** complete-refund 가 어드민 토큰으로 만든 클라이언트와 그 RPC. */
  userClients: UserClientCall[];
}

export interface Recorded {
  status: number;
  body: unknown;
  effects: Effects;
}

export interface PaymentKit {
  state: KitState;
  rpcCalls: RpcCall[];
  toss: ReturnType<typeof vi.fn>;
  userClients: UserClientCall[];
  /** 어드민 토큰 클라이언트의 rpc. */
  userRpc: ReturnType<typeof vi.fn>;
  /** 시나리오가 덮어쓰는 환경 변수. 테스트가 stubEnv 로 적용한다. */
  env: Record<string, string>;
  /** 테이블별 읽기 오류. 있으면 그 테이블의 읽기가 이 오류로 끝난다. */
  selectErrors: Record<string, { code?: string; message: string }>;
}

export interface ScenarioNext {
  status?: number;
  body: unknown;
  /** "none" 이면 새 라우트는 DB 와 토스를 전혀 부르지 않는다(이전은 불렀다). 인증이 먼저가 되어 생기는 차이에만 쓴다. */
  effects?: "none";
}

export interface Scenario {
  name: string;
  /** 요청 본문(JSON). */
  body: unknown;
  /** 요청 헤더를 덮어쓴다. 빈 문자열이면 그 헤더를 뺀다(예: authorization). */
  headers?: Record<string, string>;
  setup: (kit: PaymentKit) => void;
  /** 이전 바디에서 새 바디로 가는 고정 매핑. 없으면 이전 바디에서 ok 만 뺀 것이다. 상태가 바뀌면 status 도 적는다. */
  next?: ScenarioNext;
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

export function createPaymentKit(
  toss: ReturnType<typeof vi.fn>,
  userRpc: ReturnType<typeof vi.fn>,
): PaymentKit {
  return {
    state: createKitState(),
    rpcCalls: [],
    toss,
    userClients: [],
    userRpc,
    env: {},
    selectErrors: {},
  };
}

/** createFakeAdmin 에 rpc 인자 기록을 얹는다. */
export function recordingAdmin(kit: PaymentKit) {
  const fake = createFakeAdmin(kit.state);
  const rpc = fake.rpc;
  fake.rpc = (name: string, args: Record<string, unknown>) => {
    kit.rpcCalls.push({ name, args });
    return rpc(name, args);
  };
  const from = fake.from;
  fake.from = (table: string) => {
    const chain = from(table);
    const error = kit.selectErrors[table];
    if (error) {
      chain.maybeSingle = async () => ({ data: null, error });
      chain.single = async () => ({ data: null, error });
      // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더처럼 await 할 수 있어야 한다.
      chain.then = (resolve: (value: unknown) => unknown) =>
        resolve({ data: null, error });
    }
    return chain;
  };
  return fake;
}

const isIdempotencyRpc = (call: RpcCall) =>
  call.name.startsWith("fn_idempotency_");

export function effectsOf(kit: PaymentKit): Effects {
  return {
    updates: kit.state.updates.filter(
      (update) => !("card_sent_amount" in update.values),
    ),
    rpcs: kit.rpcCalls.filter((call) => !isIdempotencyRpc(call)),
    toss: kit.toss.mock.calls.map(([url, init]) => {
      const options = (init ?? {}) as {
        method?: string;
        headers?: Record<string, string>;
        body?: string;
      };
      return {
        method: options.method ?? "GET",
        url: String(url),
        headers: options.headers ?? {},
        body: options.body ? JSON.parse(options.body) : undefined,
      };
    }),
    userClients: kit.userClients,
  };
}

/** 이전 바디에서 새 바디로 가는 기본 매핑: ok 필드만 뺀다. */
export function withoutOk(body: unknown): unknown {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const { ok: _ok, ...rest } = body as Record<string, unknown>;
    return rest;
  }
  return body;
}

const TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
};

/** 새 라우트의 problem 바디. 요청 id 헤더를 안 보내므로 instance 는 없다. */
export function problem(
  status: number,
  code: string,
  detail: string,
  extra: Record<string, unknown> = {},
) {
  return {
    ...extra,
    type: "about:blank",
    title: TITLES[status] ?? String(status),
    status,
    detail,
    code,
  };
}

export const timeoutError = () => new DOMException("timeout", "TimeoutError");

export const PAYMENT_ENV = {
  TOSS_SECRET_KEY: "toss-secret",
  VITE_SUPABASE_PUBLISHABLE_KEY: "pub-key",
  WINNING_SUPABASE_URL: "https://db.example.test",
} as const;

/** 실행마다 달라지는 주문 번호만 고정하고 JSON 으로 만든다(이전과 새 라우트의 기록을 같은 글자로 비교한다). */
export function normalize<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value).replace(/order_\d+_[0-9a-f]{8}/g, "order_X"),
  ) as T;
}

/** 시나리오 이름은 recorded 파일의 키다. 이름이 겹치면 기록이 덮인다. */
export function assertUniqueNames(scenarios: readonly Scenario[]): void {
  const names = scenarios.map((scenario) => scenario.name);
  const duplicated = names.filter((name, i) => names.indexOf(name) !== i);
  if (duplicated.length > 0) {
    throw new Error(`시나리오 이름이 겹친다: ${duplicated.join(", ")}`);
  }
}

interface RequestableApp {
  request: (input: string, init?: RequestInit) => Response | Promise<Response>;
}

/** 시나리오 요청이 기본으로 싣는 브라우저 시간대. 시나리오 헤더가 빈 문자열이면 뺀다. */
export const PAYMENT_TEST_TIME_ZONE = "Europe/Paris"; // tz-literal-ok: 테스트가 보내는 브라우저 시간대 값

/** 새 Hono 라우트에 시나리오를 요청 한 번으로 보낸다. 멱등 키와 토큰은 시나리오 헤더가 덮어쓸 수 있다. */
export async function requestScenario(
  app: RequestableApp,
  path: string,
  scenario: Scenario,
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: "Bearer token",
    "idempotency-key": "key-1",
    "x-time-zone": PAYMENT_TEST_TIME_ZONE,
    ...scenario.headers,
  };
  for (const [name, value] of Object.entries(headers)) {
    if (value === "") delete headers[name];
  }
  const response = await app.request(path, {
    method: "POST",
    headers,
    body: JSON.stringify(scenario.body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

/** 새 라우트의 결과가 이전 기록과 같은 상태, 같은 효과이고 바디가 매핑 표와 같다고 확인한다. */
export function expectParity(
  scenario: Scenario,
  old: Recorded | undefined,
  actual: { status: number; body: unknown },
  effects: Effects,
): void {
  if (!old) throw new Error(`기록에 없는 시나리오: ${scenario.name}`);
  expect(actual.status).toBe(scenario.next?.status ?? old.status);
  expect(normalize(actual.body)).toEqual(
    scenario.next ? scenario.next.body : withoutOk(old.body),
  );
  if (scenario.next?.effects === "none") {
    expect(normalize(effects)).toEqual({
      updates: [],
      rpcs: [],
      toss: [],
      userClients: [],
    });
    return;
  }
  expect(normalize(effects)).toEqual(old.effects);
}

interface OldResult {
  status: number;
  body: unknown;
}

/** 이전 핸들러를 가짜 req, res 로 한 번 부른다. 시나리오 헤더로 토큰을 뺄 수 있다. */
export async function callOldHandler(
  handler: (req: VercelRequest, res: VercelResponse) => Promise<unknown>,
  scenario: Scenario,
): Promise<OldResult> {
  const headers: Record<string, string> = {
    authorization: "Bearer token",
    ...scenario.headers,
  };
  for (const [name, value] of Object.entries(headers)) {
    if (value === "") delete headers[name];
  }
  const captured: OldResult = { status: 0, body: undefined };
  const res = {
    setHeader: () => res,
    status(code: number) {
      captured.status = code;
      return res;
    },
    json(payload: unknown) {
      captured.body = payload;
      return res;
    },
    end(payload?: string) {
      if (payload) captured.body = JSON.parse(payload);
      return res;
    },
  } as unknown as VercelResponse;
  await handler(
    {
      method: "POST",
      headers,
      query: {},
      body: scenario.body,
    } as unknown as VercelRequest,
    res,
  );
  return captured;
}
