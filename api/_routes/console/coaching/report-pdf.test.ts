// POST /api/console/coaching/report-pdf 계약 검증. 학습진단 리포트 PDF 내려받기: 열람 범위, 감사 행 먼저, 열람자 워터마크, 오류 모양.
// 브라우저 렌더는 mock 이다(실제 렌더는 scripts/dev/report-pdf-smoke.mts).

import { beforeEach, describe, expect, test, vi } from "vitest";
import { scoreDiagnosisV3 } from "../../../../src/lib/diagnosis-v3/index.js";
import {
  CALC_EXAMPLE_CONTEXT,
  validAnswers,
} from "../../../../src/lib/diagnosis-v3/testFixtures.js";
import { SCHEMA_VERSION } from "../../../../src/lib/diagnosis-v3/version.js";
import type { KitState } from "../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  render: vi.fn(),
}));

vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

vi.mock("../../../_lib/pdf/render.js", () => ({
  renderReportPdf: kit.render,
}));

import { createRootApp } from "../../../_lib/hono/root.js";
import { coachingReportPdf } from "./report-pdf.js";

const app = createRootApp().route(
  "/api/console/coaching/report-pdf",
  coachingReportPdf,
);

const S1 = "00000000-0000-4000-8000-000000000001";
const S2 = "00000000-0000-4000-8000-000000000002";
const S3 = "00000000-0000-4000-8000-000000000003";

const FIELDS = {
  studentId: S1,
  html: "<!DOCTYPE html><html><head></head><body><main>리포트</main></body></html>",
  filename: "학습진단 리포트",
  token: "t-ok",
  baseUrl: "https://winningpage.vercel.app",
  timeZone: "America/Los_Angeles", // tz-literal-ok: 열람자 시간대로 날짜를 자르는 검증
};

let userSeq = 0;

const storedV3 = () =>
  JSON.parse(
    JSON.stringify(scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT)),
  );

function post(
  fields: Record<string, string> = {},
  options: { as?: "form" | "json"; headers?: Record<string, string> } = {},
) {
  const body = { ...FIELDS, ...fields };
  const as = options.as ?? "form";
  return app.request("/api/console/coaching/report-pdf", {
    method: "POST",
    headers: {
      "content-type":
        as === "form"
          ? "application/x-www-form-urlencoded"
          : "application/json",
      referer: "https://winningpage.vercel.app/console/coaching",
      "x-forwarded-for": "203.0.113.7",
      ...options.headers,
    },
    body:
      as === "form"
        ? new URLSearchParams(body).toString()
        : JSON.stringify(body),
  });
}

const auditRows = () =>
  kit.state.inserts.filter((i) => i.table === "admin_access_logs");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T03:30:00Z"));
  userSeq += 1;
  kit.render.mockResolvedValue(Buffer.from("%PDF-1.4 test"));
  kit.state = createKitState();
  kit.state.user = { id: `user-${userSeq}`, email: "t@example.com" };
  kit.state.actor = schoolAdminActor({
    kind: "homeroom",
    class_ids: ["c-A"],
    teacher_id: "t1",
  });
  kit.state.rows.tenants = () => ({
    school_year: 2026,
    org_type: "학교",
    name: "위닝고등학교",
  });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        {
          tenant_id: "tenant-1",
          school_year: 2026,
          status: "active",
          student_id: S1,
          grade: "고2",
          class_id: "c-A",
          number: 1,
        },
        {
          tenant_id: "tenant-1",
          school_year: 2026,
          status: "active",
          student_id: S2,
          grade: "고2",
          class_id: "c-B",
          number: 2,
        },
        {
          tenant_id: "tenant-1",
          school_year: 2026,
          status: "active",
          student_id: S3,
          grade: "고2",
          class_id: "c-A",
          number: 3,
        },
      ],
      f,
    );
  kit.state.rows.classes = () => [];
  kit.state.rows.teachers = (f) =>
    matchRows(
      [
        {
          id: "t1",
          name: "박지훈",
          login_id: "teacher01",
          tenant_id: "tenant-1",
        },
      ],
      f,
    )[0] ?? null;
  for (const table of [
    "goal_students",
    "growth_profiles",
    "growth_reports",
    "performance_sessions",
    "selfeval_sessions",
    "inquiry_sessions",
  ]) {
    kit.state.rows[table] = () => [];
  }
  // S1 과 S2 는 학습진단을 썼고 저장 리포트가 있다. S3 은 쓰지 않았다.
  kit.state.rows.diagnosis_attempts = (f) =>
    matchRows(
      [
        { id: "d1", profile_id: S1 },
        { id: "d2", profile_id: S2 },
      ],
      f,
    );
  kit.state.rows.diagnosis_reports = (f) =>
    matchRows(
      [S1, S2].map((profile_id) => ({
        attempt_id: "d",
        profile_id,
        schema_version: SCHEMA_VERSION,
        diagnosed_at: "2026-11-10T03:00:00.000Z",
        payload: storedV3(),
        snapshot: null,
      })),
      f,
    );
});

describe("POST /api/console/coaching/report-pdf", () => {
  test("a homeroom teacher gets the PDF of an in-scope student, watermarked with the viewer, and the render gets the document", async () => {
    const r = await post();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-disposition")).toContain("attachment");
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe("%PDF-1.4 test");
    expect(kit.render).toHaveBeenCalledTimes(1);
    const rendered = kit.render.mock.calls[0]?.[0] as {
      html: string;
      baseUrl: string;
    };
    expect(rendered.baseUrl).toBe(FIELDS.baseUrl);
    expect(rendered.html).toContain("<main>리포트</main>");
    // 2026-12-09T03:30Z 는 열람자 시간대(UTC-8)로 12월 8일이다.
    expect(rendered.html).toContain("박지훈 teacher01 2026-12-08");
    expect(rendered.html).toMatch(/position:\s*fixed/);
  });

  test("each download writes one export audit row for the student before the render", async () => {
    kit.render.mockImplementation(async () => {
      expect(auditRows()).toHaveLength(1);
      return Buffer.from("%PDF");
    });
    expect((await post()).status).toBe(200);
    expect(auditRows()).toHaveLength(1);
    expect(auditRows()[0]?.row).toMatchObject({
      action: "export",
      resource_key: "coachingReportPdf",
      target_id: S1,
      tenant_id: "tenant-1",
      teacher_id: "t1",
      meta: { service: "diagnosis" },
    });
  });
});
