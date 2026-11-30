// 읽기 전용 대행(결정 116)에서 쓰기 메서드가 통과하는 콘솔 라우트를 전수로 고정한다.
// 공통 처리부가 막으므로 라우트 본문까지 가는 것은 데이터를 바꾸지 않는 POST 4개(allowReadOnlyProxy)와
// 대행 시작, 종료(본사 관리자 auth:"user")뿐이어야 한다. 새 쓰기 라우트는 따로 손대지 않아도 막힌다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "../../_lib/adminRoute.testkit.js";
import {
  callHandler,
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "../app.js";
import { routes } from "../manifest.js";
import { routes as routes60 } from "../manifest-60.js";

// 아직 매니페스트에 있는 콘솔 라우트와 Hono 콘솔 앱으로 옮긴 경로를 함께 본다(경로 키는 "console/..." 로 맞춘다).
const LEGACY_ROUTES = new Map(
  Object.entries({ ...routes, ...routes60 }).filter(([path]) =>
    path.startsWith("console/"),
  ),
);
const HONO_PATHS = new Set(
  app.routes
    .map((route) => route.path)
    .filter((path) => path.startsWith("/api/console/"))
    .map((path) => path.slice("/api/".length)),
);
const CONSOLE_PATHS = [
  ...new Set([...LEGACY_ROUTES.keys(), ...HONO_PATHS]),
].sort((a, b) => a.localeCompare(b));
const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

async function callWrite(path: string, method: string, body: unknown) {
  if (HONO_PATHS.has(path)) {
    return callRoute({ app, path: `/api/${path}` }, { method, body });
  }
  const load = LEGACY_ROUTES.get(path);
  if (!load) throw new Error(`no console route ${path}`);
  const handler = (await load()).default as Parameters<typeof callHandler>[0];
  return callHandler(handler, body, method);
}

beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
  kit.state = createKitState();
  kit.state.user = { id: "hq-1", email: "hq@t.local" };
  kit.state.actor = {
    kind: "hq_proxy",
    tenant_id: "tenant-1",
    teacher_id: null,
    class_ids: [],
    proxy_session_id: "proxy-1",
    must_change_password: false,
  };
  kit.state.rows.proxy_sessions = () => ({ reason: "read_only" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("읽기 전용 대행의 쓰기 메서드", () => {
  test("허용 4개와 대행 시작, 종료만 라우트 본문까지 가고 나머지는 403 READ_ONLY_PROXY 다", async () => {
    const passed: string[] = [];
    for (const path of CONSOLE_PATHS) {
      for (const method of WRITE_METHODS) {
        const r = await callWrite(path, method, {});
        if (r.status === 405) continue;
        // coded 는 error.code, problem+json 은 최상위 code 에 싣는다.
        const body = r.body as
          | { code?: string; error?: { code?: string } }
          | undefined;
        const code = body?.error?.code ?? body?.code;
        if (r.status === 403 && code === "READ_ONLY_PROXY") continue;
        passed.push(`${method} ${path}`);
      }
    }

    expect(passed).toEqual([
      "POST console/coaching/print-log",
      "POST console/enrollment/export",
      "POST console/proxy/end",
      "POST console/proxy/start",
      "POST console/school-year/rollover/preview",
      "POST console/teachers/import-preview",
    ]);
  });

  test("막힌 쓰기는 데이터를 하나도 쓰지 않는다", async () => {
    const r = await callWrite("console/students/flag", "POST", {
      studentId: "s1",
      flag: true,
    });

    expect(r.status).toBe(403);
    expect(kit.state.inserts).toEqual([]);
    expect(kit.state.updates).toEqual([]);
    expect(kit.state.upserts).toEqual([]);
    expect(kit.state.deletes).toEqual([]);
  });
});
