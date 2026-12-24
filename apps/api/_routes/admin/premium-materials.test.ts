// /api/admin/premium-materials: 본사가 자료를 올리고, 보고, 내려받고, 지운다(MTR-004, RPT-004~007).

import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeStorage } from "#api/_lib/admin-uploads/storageTestKit.js";
import {
  callRoute,
  createAdminFake,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

// 감사 행까지 보려고 setup 의 감사 끄기를 되돌린다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const BASE = "/api/admin/premium-materials";
const TMP = "admin-uploads-tmp";

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let storage: ReturnType<typeof createFakeStorage>;
let fake: ReturnType<typeof createAdminFake>;

function setup(level: string | null = "edit", consoleKind = "none") {
  fake = createAdminFake({
    permissions: level ? [{ resource_key: "premiumDesignations", level }] : [],
    tables,
    rpcs: {
      fn_console_actor: () => ({
        data: [
          {
            kind: consoleKind,
            tenant_id: consoleKind === "none" ? null : "t1",
            teacher_id: null,
            class_ids: [],
            proxy_session_id: consoleKind === "hq_proxy" ? "s1" : null,
            must_change_password: false,
          },
        ],
        error: null,
      }),
      ...rpcs,
    },
  });
  kit.admin = Object.assign(fake, { storage: storage.storage });
}

beforeEach(() => {
  tables = {
    proxy_sessions: () => ({ data: { reason: "roster_proxy" }, error: null }),
  };
  rpcs = {};
  storage = createFakeStorage();
});

const call = (path: string, request: Parameters<typeof callRoute>[1] = {}) =>
  callRoute({ app, path: `${BASE}${path}` }, request);

describe("올리기 주소", () => {
  const issue = (fileName = "1학기 report.PDF") =>
    call("/upload-url", { method: "POST", body: { fileName } });

  test("임시 버킷의 서명 주소를 주고 임시 이름에 올린 사람을 넣는다", async () => {
    setup();
    const res = await issue();
    expect(res.status).toBe(201);
    const { tempName, uploadUrl } = res.body as Record<string, string>;
    expect(tempName).toMatch(/^[0-9a-f-]{36}\.admin1\.1_report\.pdf$/);
    expect(uploadUrl).toContain(`/${TMP}/${tempName}`);
  });

  test.each(["a.zip", "a.hwpx", "a.svg", "noext"])(
    "받지 않는 확장자 %s 는 주소를 주지 않는다",
    async (fileName) => {
      setup();
      expect((await issue(fileName)).status).toBe(400);
      expect(storage.calls).toEqual([]);
    },
  );

  test.each([
    ["권한 없는 관리자", null, "none"],
    ["보기 권한만 있는 관리자", "view", "none"],
    ["콘솔 대행 중인 본사 관리자", "edit", "hq_proxy"],
  ])("%s 는 403 이다", async (_label, level, consoleKind) => {
    setup(level, consoleKind);
    expect((await issue()).status).toBe(403);
    expect(storage.calls).toEqual([]);
  });
});
