import { GUIDE_FREETEXT_MAX_LENGTH } from "@winning/core/performance/guide-freetext.js";
import { analyzeGuideResponse } from "@winning/shared/performance/analyze-guide.js";
import { describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  authOnlyDb,
  paidDb,
  rowsDb,
  SESSION_ID,
  validationFailedFor,
} from "#api/_lib/performance/route.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));
const vision = vi.hoisted(() => ({ callVision: vi.fn() }));

vi.mock("#api/_lib/ai/gemini.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/ai/gemini.js")>()),
  callVision: vision.callVision,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/performance/analyze-guide" };

describe("analyze-guide 요청 형식", () => {
  test.each([
    ["sessionId 없음", { freetext: "a" }, "sessionId"],
    ["sessionId 가 uuid 아님", { sessionId: "x", freetext: "a" }, "sessionId"],
    [
      "attachmentIds 가 비어 있음",
      { sessionId: SESSION_ID, attachmentIds: [] },
      "attachmentIds",
    ],
    [
      "attachmentIds 가 uuid 아님",
      { sessionId: SESSION_ID, attachmentIds: ["x"] },
      "attachmentIds",
    ],
    [
      "attachmentIds 가 6개",
      { sessionId: SESSION_ID, attachmentIds: Array(6).fill(SESSION_ID) },
      "attachmentIds",
    ],
    [
      "attachmentIds 와 freetext 가 모두 없음",
      { sessionId: SESSION_ID },
      "attachmentIds",
    ],
    [
      "force 가 불리언 아님",
      { sessionId: SESSION_ID, freetext: "a", force: "yes" },
      "force",
    ],
  ])(
    "%s 이면 400 VALIDATION_FAILED 와 errors 를 낸다",
    async (_name, body, field) => {
      state.db = authOnlyDb();
      const res = await callRoute(route, { method: "POST", body });
      expect(validationFailedFor(res, field)).toBe(true);
    },
  );
});

describe("analyze-guide 도메인 규칙과 응답", () => {
  test("첨부와 직접 입력을 함께 보내면 400 AMBIGUOUS_INPUT 을 그대로 낸다", async () => {
    state.db = paidDb();
    const res = await callRoute(route, {
      method: "POST",
      body: {
        sessionId: SESSION_ID,
        attachmentIds: [SESSION_ID],
        freetext: "a",
      },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "AMBIGUOUS_INPUT",
      detail: "attachmentIds와 freetext는 함께 보낼 수 없어요.",
    });
  });

  test("직접 입력이 상한을 넘으면 400 FREETEXT_TOO_LONG 을 그대로 낸다", async () => {
    state.db = paidDb();
    const res = await callRoute(route, {
      method: "POST",
      body: {
        sessionId: SESSION_ID,
        freetext: "가".repeat(GUIDE_FREETEXT_MAX_LENGTH + 1),
      },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "FREETEXT_TOO_LONG",
      maxLength: GUIDE_FREETEXT_MAX_LENGTH,
    });
  });

  test("직접 입력 응답이 스키마를 통과한다", async () => {
    state.db = rowsDb({
      performance_sessions: [
        {
          id: SESSION_ID,
          status: "draft",
          current_step: 1,
          completed_steps: [],
          guide_json: null,
          guide_analysis_count: 0,
        },
      ],
    });
    const res = await callRoute(route, {
      method: "POST",
      body: { sessionId: SESSION_ID, freetext: "안내문 내용" },
    });
    expect(res.status).toBe(200);
    expect(analyzeGuideResponse.parse(res.body).guide).toMatchObject({
      mode: "manual",
      text: "안내문 내용",
    });
  });
});

describe("analyze-guide 스토리지 읽기", () => {
  const A1 = "7c3e4d5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f";
  const A2 = "8d4f5e6a-7b8c-4d9e-8f10-2b3c4d5e6f7a";

  test("첨부 원본 확인과 내려받기를 첨부마다 기다리지 않고 함께 시작한다", async () => {
    const attachmentRow = (id: string) => ({
      id,
      session_id: SESSION_ID,
      storage_path: `${SESSION_ID}/${id}.jpg`,
      deleted_at: null,
      ocr_status: "pending",
      byte_size: 100,
    });
    const base = rowsDb({
      performance_sessions: [
        {
          id: SESSION_ID,
          status: "draft",
          current_step: 1,
          completed_steps: [],
          guide_json: null,
          guide_analysis_count: 0,
        },
      ],
      performance_attachments: [attachmentRow(A1), attachmentRow(A2)],
    });
    const hold = () => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { gate, release };
    };
    const infoHold = hold();
    const downloadHold = hold();
    const infoStarted: string[] = [];
    const downloadStarted: string[] = [];
    state.db = {
      ...base,
      storage: {
        from: () => ({
          info: async (path: string) => {
            infoStarted.push(path);
            await infoHold.gate;
            return {
              data: { size: 100, contentType: "image/jpeg" },
              error: null,
            };
          },
          download: async (path: string) => {
            downloadStarted.push(path);
            await downloadHold.gate;
            return {
              data: { arrayBuffer: async () => new ArrayBuffer(4) },
              error: null,
            };
          },
          remove: async () => ({ data: null, error: null }),
        }),
      },
    };
    vi.spyOn(console, "error").mockImplementation(() => {});

    const request = callRoute(route, {
      method: "POST",
      body: { sessionId: SESSION_ID, attachmentIds: [A1, A2] },
    });
    await vi.waitFor(() => expect(infoStarted).toHaveLength(2));
    infoHold.release();
    await vi.waitFor(() => expect(downloadStarted).toHaveLength(2));
    downloadHold.release();

    await request;
  });
});

describe("analyze-guide 생활기록부", () => {
  const IDS = [1, 2, 3, 4, 5].map(
    (n) => `7c3e4d5f-6a7b-4c8d-9e0f-1a2b3c4d5e6${n}`,
  );

  // 첨부 행의 조회, 갱신, 삭제, 추가를 실제로 반영하는 가짜. 막힌 뒤의 다음 요청을 보려면 상태가 남아야 한다.
  function recordDb(options: { removeError?: boolean } = {}) {
    let rows: Record<string, unknown>[] = IDS.map((id) => ({
      id,
      session_id: SESSION_ID,
      storage_path: `me/${SESSION_ID}/${id}.jpg`,
      deleted_at: null,
      ocr_status: "pending",
      byte_size: 100,
    }));
    const removed: string[][] = [];
    const sessionPatches: Record<string, unknown>[] = [];
    const base = rowsDb({
      performance_sessions: [
        {
          id: SESSION_ID,
          status: "draft",
          current_step: 1,
          completed_steps: [],
          guide_json: null,
          guide_analysis_count: 0,
        },
      ],
    });
    const attachments = () => {
      let ids: string[] | null = null;
      let patch: Record<string, unknown> | null = null;
      let remove = false;
      const matched = () =>
        rows.filter((row) => !ids || ids.includes(row.id as string));
      const run = () => {
        const hit = matched();
        if (remove) rows = rows.filter((row) => !hit.includes(row));
        else if (patch) for (const row of hit) Object.assign(row, patch);
        return { data: hit, error: null };
      };
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.eq = (column: string, value: string) => {
        if (column === "id") ids = [value];
        return q;
      };
      q.in = (_column: string, values: string[]) => {
        ids = values;
        return q;
      };
      q.update = (value: Record<string, unknown>) => {
        patch = value;
        return q;
      };
      q.delete = () => {
        remove = true;
        return q;
      };
      q.insert = (value: Record<string, unknown>) => {
        rows.push({ id: "8d4f5e6a-7b8c-4d9e-8f10-2b3c4d5e6f7a", ...value });
        return {
          select: () => ({
            single: async () => ({ data: rows.at(-1), error: null }),
          }),
        };
      };
      // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더 thenable 모킹
      q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
        Promise.resolve(run()).then(ok, bad);
      return q;
    };
    state.db = {
      ...base,
      from: (table: string) => {
        if (table === "performance_attachments") return attachments();
        const q = base.from(table);
        q.update = (value: Record<string, unknown>) => {
          sessionPatches.push(value);
          return q;
        };
        return q;
      },
      storage: {
        from: () => ({
          info: async () => ({
            data: { size: 100, contentType: "image/jpeg" },
            error: null,
          }),
          download: async () => ({
            data: { arrayBuffer: async () => new ArrayBuffer(4) },
            error: null,
          }),
          remove: async (paths: string[]) => {
            removed.push(paths);
            return options.removeError
              ? { data: null, error: { message: "boom" } }
              : { data: null, error: null };
          },
          createSignedUploadUrl: async (path: string) => ({
            data: { path, token: "tok", signedUrl: "https://signed" },
            error: null,
          }),
        }),
      },
    };
    return { rows: () => rows, removed, sessionPatches };
  }

  const analyze = () =>
    callRoute(route, {
      method: "POST",
      body: { sessionId: SESSION_ID, attachmentIds: IDS },
    });
  const uploadAgain = () =>
    callRoute(
      { app, path: "/api/performance/upload-url" },
      {
        method: "POST",
        body: { sessionId: SESSION_ID, mimeType: "image/jpeg", byteSize: 100 },
      },
    );

  test("표시가 있으면 저장하지 않고 원본과 행을 지운 뒤 422 로 알리고, 같은 세션에서 다시 올릴 수 있다", async () => {
    const db = recordDb();
    vision.callVision.mockResolvedValue("RECORD_BOOK_DETECTED\n");
    expect((await uploadAgain()).status).toBe(409);

    const res = await analyze();

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: "RECORD_BOOK_DETECTED",
      detail:
        "생활기록부로 보여서 올릴 수 없어요. 파일은 지웠고 내용은 저장하지 않았어요. 학교에서 받은 수행평가 안내문을 올려 주세요.",
    });
    expect(db.removed).toEqual([IDS.map((id) => `me/${SESSION_ID}/${id}.jpg`)]);
    expect(db.rows()).toEqual([]);
    expect(db.sessionPatches.some((patch) => "guide_json" in patch)).toBe(
      false,
    );
    expect((await uploadAgain()).status).toBe(200);
  });

  test("원본 삭제가 실패하면 행을 pending 으로 남겨 정리 작업이 다시 집게 한다", async () => {
    const db = recordDb({ removeError: true });
    vision.callVision.mockResolvedValue("RECORD_BOOK_DETECTED");
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await analyze();

    expect(res.status).toBe(422);
    expect(db.rows()).toHaveLength(IDS.length);
    for (const row of db.rows()) {
      expect(row).toMatchObject({
        ocr_status: "pending",
        ocr_text: null,
        deleted_at: null,
      });
      expect(row.storage_path).not.toBeNull();
    }
    expect(db.sessionPatches.some((patch) => "guide_json" in patch)).toBe(
      false,
    );
  });

  test.each([
    [
      "모델 호출이 실패하면",
      502,
      () => vision.callVision.mockRejectedValue(new Error("SAFETY")),
    ],
    ["빈 응답이면", 422, () => vision.callVision.mockResolvedValue("  ")],
  ])("%s 원본을 바로 지운다", async (_name, status, arrange) => {
    const db = recordDb();
    arrange();
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await analyze();

    expect(res.status).toBe(status);
    expect(db.removed).toEqual([IDS.map((id) => `me/${SESSION_ID}/${id}.jpg`)]);
    for (const row of db.rows()) {
      expect(row).toMatchObject({ ocr_status: "failed", storage_path: null });
      expect(row.deleted_at).not.toBeNull();
    }
  });

  test("생활기록부를 말하기만 하는 안내문은 지금처럼 저장한다", async () => {
    const db = recordDb();
    const text =
      "[수행평가 기본 정보]\n- 특이사항: 생활기록부 세부능력 및 특기사항에 기록될 수 있음";
    vision.callVision.mockResolvedValue(text);

    const res = await analyze();

    expect(res.status).toBe(200);
    expect(db.sessionPatches).toContainEqual(
      expect.objectContaining({
        guide_json: expect.objectContaining({ text }),
      }),
    );
    expect(db.removed).toEqual([]);
    for (const row of db.rows()) expect(row.ocr_text).toBe(text);
  });

  test("분석 호출 한 번의 지시에 판단 규칙을 싣고 버전을 올린다", async () => {
    recordDb();
    vision.callVision.mockReset();
    vision.callVision.mockResolvedValue("안내문");

    const res = await analyze();

    expect(vision.callVision).toHaveBeenCalledTimes(1);
    const system = vision.callVision.mock.calls[0]?.[0] as string;
    expect(system).toContain(
      "학교생활기록부의 전체나 일부를 찍거나 캡처하거나 그대로 옮긴 것이면",
    );
    expect(system).toContain("RECORD_BOOK_DETECTED 한 줄만 출력하세요");
    expect(system).toContain("여러 장 가운데 하나라도");
    expect(system).toContain(
      "생활기록부를 말하기만 하면 생활기록부가 아닙니다",
    );
    expect(res.body).toMatchObject({ promptVersion: "guide-v2" });
    expect(vision.callVision.mock.calls[0]?.[2]).toContain(
      "생활기록부 확인이 먼저입니다. 한 장이라도 학교생활기록부면 안내문으로 정리하지 말고 RECORD_BOOK_DETECTED 한 줄만 출력하세요.",
    );
  });

  test("1장이면 사용자 지시는 원문 한 문장 그대로다", async () => {
    recordDb();
    vision.callVision.mockReset();
    vision.callVision.mockResolvedValue("안내문");

    await callRoute(route, {
      method: "POST",
      body: { sessionId: SESSION_ID, attachmentIds: [IDS[0]] },
    });

    expect(vision.callVision.mock.calls[0]?.[2]).toBe(
      "수행평가 안내문의 모든 정보를 추출해주세요.",
    );
  });
});
