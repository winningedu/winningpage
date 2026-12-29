// POST /api/growth/collect: Hono 라우트를 루트 앱으로 부른다.
// DB 와 Storage 에 묶인 함수(collectDb, extractRunner)는 가짜로 바꿔 분기와 응답 모양을 본다.

import { STUDENT_RECORD_NAME_MESSAGE } from "@winning/shared/common/studentRecord.js";
import {
  collectCommitResponseSchema,
  collectSummaryResponseSchema,
  extractResponseSchema,
  uploadUrlResponseSchema,
} from "@winning/shared/growth/collect.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute, createAdminFake } from "#api/_lib/adminRoute.testkit.js";

const REPORT_ID = "123e4567-e89b-12d3-a456-426614174000";
const UPLOAD_ID = "223e4567-e89b-12d3-a456-426614174000";

const summary = {
  range: { semesters: ["고2-1"], description: "고2 1학기" },
  omitted: { ids: [], reasons: [] },
  bySource: {
    performance: 0,
    self: 0,
    deep: 0,
    manual: 1,
    upload: 0,
    total: 1,
  },
  byGroup: { curricular: 1, extracurricular: 0, unclassified: 0 },
  semesters: [],
  firstYear: { count: 0, level: "none", label: "없음" },
  uploadsPending: 0,
  uploads: [],
  uploadQuotaBySemester: {},
  analysisActivityIds: [],
  gradeInputs: { system: null, semesters: [], note: null },
  monthlyPlan: false,
  warnings: [],
};

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  openReportId: "123e4567-e89b-12d3-a456-426614174000" as string | null,
  summary: null as unknown,
  commitResult: true as unknown,
  claim: null as unknown,
  exists: null as unknown,
  extraction: null as unknown,
  uploads: [] as unknown[],
  calls: [] as string[],
  settingMissing: false,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/ai/telemetry/trace.js", () => ({
  createAiTrace: () => ({ flush: async () => undefined }),
}));

vi.mock("#api/_lib/afterResponse.js", () => ({
  scheduleAfterResponse: () => undefined,
}));

vi.mock("#api/_lib/growth/intake/extractRunner.js", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("#api/_lib/growth/intake/extractRunner.js")
  >()),
  runExtraction: async () => kit.extraction,
}));

vi.mock("#api/_lib/growth/intake/collectDb.js", async () => {
  const { GrowthSettingError } = await import(
    "#api/_lib/growth/intake/appSettings.js"
  );
  return {
    findOpenReportId: async () => kit.openReportId,
    computeSummary: async () => {
      if (kit.settingMissing) throw new GrowthSettingError("missing");
      return { summary: kit.summary, rows: [] };
    },
    loadUploads: async () => kit.uploads,
    claimUpload: async () => kit.claim,
    updateProcessing: async (
      _db: unknown,
      _u: string,
      _id: string,
      patch: unknown,
    ) => {
      kit.calls.push(`update:${JSON.stringify(patch)}`);
      return true;
    },
    applyOutcome: async () => ({ uploadId: UPLOAD_ID, status: "ok" }),
    markOriginalLeft: async (
      _db: unknown,
      _u: string,
      _id: string,
      error: string,
    ) => {
      kit.calls.push(`left:${error}`);
    },
  };
});

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/growth/collect" };

const aggregate = (action: "summary" | "commit") => ({
  action,
  track: "고2",
});

const uploadBody = {
  action: "upload-url",
  fileName: "a.pdf",
  mimeType: "application/pdf",
  byteSize: 10,
  gradeLabel: "고2",
  semester: 1,
  consent: true,
};

function fakeDb(overrides: { rpc?: unknown; signed?: unknown } = {}) {
  const base = createAdminFake({
    permissions: [],
    rpcs: {
      fn_growth_commit_collect: () => ({
        data: overrides.rpc ?? kit.commitResult,
        error: null,
      }),
    },
    tables: {
      growth_profiles: () => ({ data: null, error: null }),
      growth_uploads: (query) => {
        kit.calls.push(`uploads:${query.calls.map((c) => c.method).join(",")}`);
        return query.calls.some((c) => c.method === "insert")
          ? { data: { id: UPLOAD_ID }, error: null }
          : { data: kit.exists, error: null };
      },
    },
  });
  return Object.assign(base, {
    storage: {
      from: () => ({
        createSignedUploadUrl: async () =>
          overrides.signed ?? {
            data: { token: "tok", signedUrl: "https://signed" },
            error: null,
          },
        remove: async () => ({ error: null }),
      }),
    },
  });
}

beforeEach(() => {
  kit.admin = fakeDb();
  kit.openReportId = REPORT_ID;
  kit.summary = summary;
  kit.commitResult = true;
  kit.claim = null;
  kit.exists = null;
  kit.extraction = null;
  kit.uploads = [];
  kit.calls = [];
  kit.settingMissing = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/growth/collect 공통", () => {
  test("본문 모양이 틀리면 400 VALIDATION_FAILED", async () => {
    const r = await callRoute(route, { method: "POST", body: { action: "x" } });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("진행 중인 회차가 없으면 404 NO_OPEN_REPORT", async () => {
    kit.openReportId = null;
    const r = await callRoute(route, {
      method: "POST",
      body: aggregate("summary"),
    });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NO_OPEN_REPORT" });
  });

  test("설정이 없으면 500 SETTING_MISSING", async () => {
    kit.settingMissing = true;
    const r = await callRoute(route, {
      method: "POST",
      body: aggregate("summary"),
    });
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "SETTING_MISSING" });
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const r = await callRoute(route, { method: "GET" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("POST");
  });
});

describe("POST /api/growth/collect summary, commit", () => {
  test("summary 는 ok 필드 없이 집계와 활동을 주고 계약 스키마로 읽힌다", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: aggregate("summary"),
    });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    expect(collectSummaryResponseSchema.parse(r.body).reportId).toBe(REPORT_ID);
  });

  test("commit 은 committed true 를 준다", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: aggregate("commit"),
    });
    expect(r.status).toBe(200);
    expect(collectCommitResponseSchema.parse(r.body).committed).toBe(true);
  });

  test("처리 중인 파일이 있으면 409 UPLOADS_PENDING 과 uploads", async () => {
    kit.summary = { ...summary, uploadsPending: 1, uploads: [] };
    const r = await callRoute(route, {
      method: "POST",
      body: aggregate("commit"),
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "UPLOADS_PENDING", uploads: [] });
  });

  test("RPC 가 잠금으로 거절하면 409 REPORT_LOCKED", async () => {
    kit.admin = fakeDb({ rpc: false });
    const r = await callRoute(route, {
      method: "POST",
      body: aggregate("commit"),
    });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "REPORT_LOCKED" });
  });
});

describe("POST /api/growth/collect upload-url", () => {
  test("업로드 URL 을 ok 필드 없이 준다", async () => {
    const r = await callRoute(route, { method: "POST", body: uploadBody });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    expect(uploadUrlResponseSchema.parse(r.body).uploadId).toBe(UPLOAD_ID);
  });

  test("지원하지 않는 형식은 회차 확인보다 먼저 415 UNSUPPORTED_MIME", async () => {
    kit.openReportId = null;
    const r = await callRoute(route, {
      method: "POST",
      body: { ...uploadBody, mimeType: "video/mp4" },
    });
    expect(r.status).toBe(415);
    expect(r.body).toMatchObject({ code: "UNSUPPORTED_MIME" });
  });

  test("너무 큰 파일은 413 FILE_TOO_LARGE", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: { ...uploadBody, byteSize: 11 * 1024 * 1024 },
    });
    expect(r.status).toBe(413);
    expect(r.body).toMatchObject({ code: "FILE_TOO_LARGE" });
  });

  test("이름에 생활기록부가 있으면 행과 서명 URL 없이 422 RECORD_BOOK_DETECTED", async () => {
    const r = await callRoute(route, {
      method: "POST",
      body: { ...uploadBody, fileName: "2학년 생기부.pdf".normalize("NFD") },
    });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({
      code: "RECORD_BOOK_DETECTED",
      detail: STUDENT_RECORD_NAME_MESSAGE,
    });
    expect(kit.calls).toEqual([]);
  });

  test("서명 URL 발급이 실패하면 방금 행을 지우고 500 이다", async () => {
    kit.admin = fakeDb({ signed: { data: null, error: { message: "boom" } } });
    const r = await callRoute(route, { method: "POST", body: uploadBody });
    expect(r.status).toBe(500);
    expect(
      kit.calls.some((c) => c.startsWith("uploads:") && c.includes("delete")),
    ).toBe(true);
  });
});

describe("POST /api/growth/collect extract", () => {
  const body = { action: "extract", uploadId: UPLOAD_ID };

  test("선점한 행이 없고 기록도 없으면 404 UPLOAD_NOT_FOUND", async () => {
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "UPLOAD_NOT_FOUND" });
  });

  test("선점한 행이 없고 기록이 있으면 409 UPLOAD_NOT_PENDING", async () => {
    kit.exists = { id: UPLOAD_ID };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "UPLOAD_NOT_PENDING" });
  });

  const claimed = {
    id: UPLOAD_ID,
    mime_type: "application/pdf",
    file_name: "a.pdf",
    grade_label: "고2",
    semester: 1,
  };

  test("추출이 끝나면 ok 필드 없이 결과를 준다", async () => {
    kit.claim = claimed;
    kit.extraction = { kind: "parsed", parse: { ok: true, extracted: {} } };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("ok");
    expect(extractResponseSchema.parse(r.body).uploadId).toBe(UPLOAD_ID);
  });

  test("생활기록부면 422 RECORD_BOOK_DETECTED 로 행을 failed 로 닫고 원본을 지운다", async () => {
    kit.claim = claimed;
    kit.extraction = { kind: "recordBook" };
    const removed: string[][] = [];
    const db = fakeDb();
    kit.admin = Object.assign(db, {
      storage: {
        from: () => ({
          remove: async (paths: string[]) => {
            removed.push(paths);
            return { error: null };
          },
        }),
      },
    });
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({
      code: "RECORD_BOOK_DETECTED",
      detail:
        "생활기록부로 보여서 올릴 수 없어요. 파일은 지웠고 내용은 저장하지 않았어요. 직접 쓴 활동 자료를 올려 주세요.",
    });
    const updates = kit.calls.filter((c) => c.startsWith("update:"));
    expect(updates).toHaveLength(1);
    expect(updates[0]).toContain('"extraction_status":"failed"');
    expect(updates[0]).not.toContain("extracted");
    expect(removed).toHaveLength(1);
  });

  test.each([
    [
      "추출에 성공한 행",
      { kind: "parsed", parse: { ok: true, extracted: {} } },
      "원본 삭제 실패",
    ],
    [
      "생활기록부로 막힌 행",
      { kind: "recordBook" },
      "생활기록부 감지, 원본 삭제 실패",
    ],
  ])(
    "%s의 원본을 지우지 못하면 크론이 다시 지우게 표시하고 응답은 그대로다",
    async (_name, extraction, mark) => {
      kit.claim = claimed;
      kit.extraction = extraction;
      kit.admin = Object.assign(fakeDb(), {
        storage: {
          from: () => ({ remove: async () => ({ error: { message: "x" } }) }),
        },
      });
      const r = await callRoute(route, { method: "POST", body });
      expect(r.status).toBe(extraction.kind === "parsed" ? 200 : 422);
      expect(kit.calls.filter((c) => c.startsWith("left:"))).toEqual([
        `left:${mark}`,
      ]);
    },
  );

  test("모델이 실패하면 502 로 응답하고 업로드 행에는 사유를 기록한다", async () => {
    kit.claim = claimed;
    kit.extraction = { kind: "upstream" };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(502);
    expect(r.body).toMatchObject({ code: "EXTRACTION_UPSTREAM_FAILED" });
    const updates = kit.calls.filter((c) => c.startsWith("update:"));
    expect(updates).toHaveLength(1);
    expect(updates[0]).toContain("모델 호출 실패");
    expect(updates[0]).not.toContain("내부 오류");
  });

  test("예외로 끝나면 행을 내부 오류로 실패 처리하고 500 이다", async () => {
    kit.claim = { ...claimed, grade_label: null };
    const r = await callRoute(route, { method: "POST", body });
    expect(r.status).toBe(500);
    expect(kit.calls.some((c) => c.includes("내부 오류"))).toBe(true);
  });
});
