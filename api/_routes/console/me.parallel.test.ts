// GET /api/console/me 의 병렬 읽기: 기관, 교사, 담당 배정, 학급, 대행 세션은 행위자 값만으로 정해져 함께 시작하고,
// 그룹 이름만 학급 결과가 있어야 시작한다. 각 읽기는 테스트가 푸는 deferred 라 시작 순서와 끝나는 순서를 테스트가 정한다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  admin: null as unknown,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

type Table =
  | "tenants"
  | "teachers"
  | "teacher_class_assignments"
  | "classes"
  | "class_groups"
  | "proxy_sessions";

function deferred() {
  let open: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

// 테이블 읽기의 끝(maybeSingle 이나 await)에서 시작을 기록하고 문을 열 때까지 결과를 미룬다.
function gatedAdmin(state: KitState) {
  const base = createFakeAdmin(state);
  const started: string[] = [];
  const gates: Record<string, ReturnType<typeof deferred>> = {};
  const gateOf = (table: string) => {
    gates[table] ??= deferred();
    return gates[table];
  };
  const actorReads = new Set<string>();
  const gated = (table: string, read: PromiseLike<unknown>) => {
    // 콘솔 미들웨어가 행위자 판정에서 읽는 교사 행과 대행 세션 행(각 첫 읽기)은 거치지 않고 지나간다.
    if (
      (table === "teachers" || table === "proxy_sessions") &&
      !actorReads.has(table)
    ) {
      actorReads.add(table);
      return Promise.resolve(read);
    }
    started.push(table);
    return gateOf(table).promise.then(() => read);
  };
  const from = (table: string) => {
    const chain = base.from(table);
    const wrap = (target: typeof chain): unknown =>
      new Proxy(target, {
        get(self, prop) {
          if (prop === "maybeSingle" || prop === "single") {
            return () => gated(table, Promise.resolve(self));
          }
          if (prop === "then") {
            return (resolve: (value: unknown) => unknown) =>
              gated(table, Promise.resolve(self)).then(resolve);
          }
          const member: unknown = Reflect.get(self, prop);
          if (typeof member !== "function") return member;
          return (...args: unknown[]) => {
            const out: unknown = member.apply(self, args);
            return out === self ? wrap(self) : out;
          };
        },
      });
    return wrap(chain);
  };
  return {
    admin: { ...base, from },
    started,
    open: (table: Table) => gateOf(table).open(),
  };
}

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = {
    kind: "hq_proxy",
    tenant_id: "tenant-1",
    teacher_id: "teacher-1",
    class_ids: ["class-1"],
    proxy_session_id: "session-1",
    must_change_password: false,
  };
  kit.state.rows.tenants = () => ({
    id: "tenant-1",
    code: "S1",
    name: "한빛중학교",
    org_type: "학교",
  });
  kit.state.rows.teachers = () => ({
    id: "teacher-1",
    login_id: "A",
    name: "김담임",
    role: "homeroom",
  });
  kit.state.rows.teacher_class_assignments = () => [
    { class_id: "class-1", is_primary: true },
  ];
  kit.state.rows.classes = () => [
    { id: "class-1", grade: "고2", name: "3", group_id: "group-1" },
  ];
  kit.state.rows.class_groups = () => [{ id: "group-1", name: "A그룹" }];
  kit.state.rows.proxy_sessions = () => ({
    id: "session-1",
    expires_at: "2026-11-06T09:00:00Z",
  });
});

describe("GET /api/console/me 병렬 읽기", () => {
  test("기관, 교사, 담당 배정, 학급, 대행 세션 읽기는 하나도 끝나기 전에 모두 시작하고 그룹은 학급 뒤에 읽는다", async () => {
    const gate = gatedAdmin(kit.state);
    kit.admin = gate.admin;

    const response = callRoute(
      { app, path: "/api/console/me" },
      { method: "GET" },
    );

    await vi.waitFor(() =>
      expect([...gate.started].sort()).toEqual([
        "classes",
        "proxy_sessions",
        "teacher_class_assignments",
        "teachers",
        "tenants",
      ]),
    );
    gate.open("tenants");
    gate.open("teachers");
    gate.open("teacher_class_assignments");
    gate.open("proxy_sessions");
    await Promise.resolve();
    expect(gate.started).not.toContain("class_groups");
    gate.open("classes");
    await vi.waitFor(() => expect(gate.started).toContain("class_groups"));
    gate.open("class_groups");

    const r = await response;
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      classes: [{ id: "class-1", group: "A그룹", isPrimary: true }],
      proxySession: { id: "session-1" },
    });
  });

  test("기관 읽기가 실패하면 뒤 읽기가 먼저 실패해도 기관 오류가 응답을 정한다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.rows.tenants = () => null;
    kit.state.rows.teachers = () => null;
    const gate = gatedAdmin(kit.state);
    kit.admin = gate.admin;

    const response = callRoute(
      { app, path: "/api/console/me" },
      { method: "GET" },
    );
    await vi.waitFor(() => expect(gate.started).toContain("proxy_sessions"));
    for (const table of [
      "proxy_sessions",
      "classes",
      "teacher_class_assignments",
      "teachers",
      "tenants",
    ] as const) {
      gate.open(table);
    }

    const r = await response;
    expect(r.status).toBe(500);
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toContain(
      "tenant read",
    );
  });
});
