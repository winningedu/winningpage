// POST /api/selfeval/pick-records: 연계 판정과 목록, 연계 편집, 선택, 직접 입력. Hono 라우트를 루트 앱으로 부른다.
// DB 계층과 모델은 가짜로 바꾼다. 성공 응답은 계약 스키마(packages/shared/selfeval/pick.ts)로 읽어 서버와 브라우저가 같은 모양인지 본다.

import {
  pickLinkResponseSchema,
  pickListResponseSchema,
  pickManualResponseSchema,
  pickSelectResponseSchema,
} from "@winning/shared/selfeval/pick.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute, createAdminFake } from "#api/_lib/adminRoute.testkit.js";

const m = vi.hoisted(() => ({
  state: { admin: null as unknown },
  readSelfevalAccess: vi.fn(),
  callStructured: vi.fn(),
  loadSession: vi.fn(),
  loadActivityRecords: vi.fn(),
  loadUsedActivityIds: vi.fn(),
  loadSessionActivities: vi.fn(),
  loadRecordLinks: vi.fn(),
  insertManualActivity: vi.fn(),
  insertModelLinks: vi.fn(),
  saveRecordLink: vi.fn(),
  replaceSessionActivities: vi.fn(),
  updateSession: vi.fn(),
  claimStep: vi.fn(),
  finishStep: vi.fn(),
  terminateSession: vi.fn(),
  reverseCredit: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => m.state.admin,
}));
vi.mock("#api/_lib/ai/gemini.js", () => ({
  callStructured: m.callStructured,
}));
vi.mock("#api/_lib/selfeval/access.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/selfeval/access.js")>()),
  readSelfevalAccess: m.readSelfevalAccess,
}));
vi.mock("#api/_lib/selfeval/db.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/selfeval/db.js")>()),
  loadSession: m.loadSession,
  loadActivityRecords: m.loadActivityRecords,
  loadUsedActivityIds: m.loadUsedActivityIds,
  loadSessionActivities: m.loadSessionActivities,
  loadRecordLinks: m.loadRecordLinks,
  insertManualActivity: m.insertManualActivity,
  insertModelLinks: m.insertModelLinks,
  saveRecordLink: m.saveRecordLink,
  replaceSessionActivities: m.replaceSessionActivities,
  updateSession: m.updateSession,
  claimStep: m.claimStep,
  finishStep: m.finishStep,
  terminateSession: m.terminateSession,
  reverseCredit: m.reverseCredit,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/selfeval/pick-records" };

const record = (id: string, p: Record<string, unknown> = {}) => ({
  id,
  sourceProgram: "performance",
  status: "confirmed",
  gradeLabel: null,
  semester: null,
  subjectGroup: "수학",
  subject: "수학",
  topic: `주제${id}`,
  concept: `개념${id} 공통개념`,
  method: `방법${id}`,
  result: "결과를 보고 한계를 판단함 1 2",
  limitation: `한계${id}`,
  numbers: ["3", "4"],
  sources: [],
  createdAt: "2026-01-01T00:00:00Z",
  submittedAt: "2026-02-01T00:00:00Z",
  ...p,
});

const session = (stepState: unknown = {}) => ({
  id: "s1",
  profile_id: "me",
  status: "in_progress",
  current_step: 1,
  area: "subject",
  subject: "수학",
  activity_name: null,
  target_chars: 500,
  growth_snapshot: null,
  growth_applied: false,
  plan_item_id: null,
  step_state: stepState,
});

const okState = {
  steps: {
    link: {
      status: "ok",
      attempts: 1,
      startedAt: null,
      finishedAt: null,
      issues: [],
    },
  },
};

const call = (body: Record<string, unknown>) =>
  callRoute(route, { method: "POST", body: { sessionId: "s1", ...body } });

beforeEach(() => {
  vi.resetAllMocks();
  m.state.admin = createAdminFake({ permissions: [] });
  m.readSelfevalAccess.mockResolvedValue({ allowed: true, tenantReason: null });
  m.loadSession.mockResolvedValue(session());
  m.loadActivityRecords.mockResolvedValue([
    record("core", { topic: "핵심주제" }),
    record("a"),
    record("b", { subjectGroup: "국어", subject: "국어" }),
  ]);
  m.loadUsedActivityIds.mockResolvedValue(new Set());
  m.loadSessionActivities.mockResolvedValue([]);
  m.loadRecordLinks.mockResolvedValue([]);
  m.claimStep.mockResolvedValue({ kind: "claimed", attempts: 1 });
  m.finishStep.mockResolvedValue(true);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const modelReply = (judgments: unknown[]) => ({
  text: JSON.stringify({ judgments }),
  finishReason: "STOP",
});

describe("pick-records link", () => {
  test("judges once with the model, stores new links and returns the checked list", async () => {
    m.callStructured.mockResolvedValue(
      modelReply([
        {
          from: "R0",
          to: "R1",
          linked: true,
          link_type: "background",
          strength: "explicit",
          quote_from: "개념core 공통개념",
          quote_to: "개념a 공통개념",
        },
      ]),
    );
    const res = await call({ action: "link" });
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).not.toHaveProperty("ok");
    expect(m.callStructured).toHaveBeenCalledTimes(1);
    expect(m.claimStep.mock.calls[0]?.[3]).toBe("link");
    expect(m.insertModelLinks).toHaveBeenCalledTimes(1);
    expect(pickLinkResponseSchema.parse(res.body)).toMatchObject({
      linkStatus: "ok",
      linkUnchecked: false,
      maxSelect: 7,
      cached: false,
    });
  });

  test("does not call the model again once the link step is done", async () => {
    m.loadSession.mockResolvedValue(session(okState));
    m.loadRecordLinks.mockResolvedValue([
      {
        fromId: "core",
        toId: "a",
        type: "background",
        strength: "explicit",
        source: "model",
        confirmed: false,
        deleted: false,
        note: null,
        quoteFrom: "x",
        quoteTo: "y",
      },
    ]);
    const res = await call({ action: "link" });
    expect(m.callStructured).not.toHaveBeenCalled();
    expect(m.claimStep).not.toHaveBeenCalled();
    const body = pickLinkResponseSchema.parse(res.body);
    expect(body).toMatchObject({ cached: true, linkStatus: "ok" });
    expect(body.links).toHaveLength(1);
    expect(
      body.candidates.find((c) => c.activity.id === "a")?.linkState?.linked,
    ).toBe(true);
  });

  test("falls back to top 3 with linkUnchecked when the model fails, and keeps the session", async () => {
    m.callStructured.mockRejectedValue(new Error("boom"));
    const res = await call({ action: "link" });
    expect(res.status).toBe(200);
    expect(pickLinkResponseSchema.parse(res.body)).toMatchObject({
      linkUnchecked: true,
      linkStatus: "unchecked",
      maxSelect: 7,
      linkError: "MODEL_UPSTREAM_FAILED",
    });
    expect(m.terminateSession).not.toHaveBeenCalled();
    expect(m.insertModelLinks).not.toHaveBeenCalled();
  });

  test("falls back without ending the session when attempts are exhausted", async () => {
    m.claimStep.mockResolvedValue({ kind: "exhausted", attempts: 10 });
    const res = await call({ action: "link" });
    expect(res.body).toMatchObject({
      linkUnchecked: true,
      linkError: "ATTEMPTS_EXHAUSTED",
    });
    expect(m.callStructured).not.toHaveBeenCalled();
    expect(m.terminateSession).not.toHaveBeenCalled();
  });

  test("requires the basic input step first as a 409 STEP_ORDER problem", async () => {
    m.loadSession.mockResolvedValue({ ...session(), current_step: 0 });
    const res = await call({ action: "link" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STEP_ORDER",
      detail: "기본 입력을 먼저 저장해 주세요.",
      requiredStep: 1,
    });
  });
});

describe("pick-records list", () => {
  test("returns the candidate list without an ok field and parses with the contract", async () => {
    const res = await call({ action: "list" });
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("ok");
    const body = pickListResponseSchema.parse(res.body);
    expect(body.candidates.map((c) => c.activity.id).sort()).toEqual([
      "a",
      "b",
      "core",
    ]);
    expect(body).toMatchObject({
      linkStatus: "pending",
      selection: null,
      growthApplied: false,
      currentStep: 1,
    });
  });

  test("requires the basic input step first", async () => {
    m.loadSession.mockResolvedValue({ ...session(), current_step: 0 });
    const res = await call({ action: "list" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "STEP_ORDER" });
  });
});

describe("pick-records link edits", () => {
  const stored = {
    fromId: "core",
    toId: "a",
    type: "background",
    strength: "implicit",
    source: "model",
    confirmed: false,
    deleted: false,
    note: null,
    quoteFrom: "x",
    quoteTo: "y",
  };
  beforeEach(() => {
    m.loadSession.mockResolvedValue(session(okState));
    m.loadRecordLinks.mockResolvedValue([stored]);
  });

  test("delete-link marks the pair deleted and returns the list body", async () => {
    const res = await call({
      action: "delete-link",
      fromId: "a",
      toId: "core",
    });
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("ok");
    pickLinkResponseSchema.parse(res.body);
    expect(m.saveRecordLink).toHaveBeenCalledWith(
      expect.anything(),
      "s1",
      expect.objectContaining({ fromId: "core", toId: "a", deleted: true }),
    );
  });

  test("confirm-link confirms an implicit link", async () => {
    await call({ action: "confirm-link", fromId: "core", toId: "a" });
    expect(m.saveRecordLink).toHaveBeenCalledWith(
      expect.anything(),
      "s1",
      expect.objectContaining({ confirmed: true }),
    );
  });

  test("add-link needs a note and stores a confirmed explicit student link", async () => {
    const bad = await call({
      action: "add-link",
      fromId: "core",
      toId: "b",
      type: "complement",
      note: " ",
    });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: "NOTE_REQUIRED" });
    expect(m.saveRecordLink).not.toHaveBeenCalled();
    const ok = await call({
      action: "add-link",
      fromId: "core",
      toId: "b",
      type: "complement",
      note: "국어에서 같은 소재를 다뤘어요",
    });
    expect(ok.status).toBe(200);
    expect(m.saveRecordLink).toHaveBeenCalledWith(
      expect.anything(),
      "s1",
      expect.objectContaining({
        source: "student",
        strength: "explicit",
        confirmed: true,
        note: "국어에서 같은 소재를 다뤘어요",
      }),
    );
  });

  test("add-link with an unknown type or the same activity keeps its own code", async () => {
    const type = await call({
      action: "add-link",
      fromId: "core",
      toId: "b",
      type: "nope",
      note: "x",
    });
    expect(type.status).toBe(400);
    expect(type.body).toMatchObject({ code: "INVALID_LINK_TYPE" });
    const same = await call({
      action: "add-link",
      fromId: "core",
      toId: "core",
      type: "complement",
      note: "x",
    });
    expect(same.status).toBe(400);
    expect(same.body).toMatchObject({ code: "SAME_ACTIVITY" });
  });

  test("add-link keeps the unchecked list status when the link check failed", async () => {
    m.loadSession.mockResolvedValue(
      session({
        steps: {
          link: { ...okState.steps.link, status: "failed" },
        },
      }),
    );
    m.loadRecordLinks.mockResolvedValue([]);
    const res = await call({
      action: "add-link",
      fromId: "core",
      toId: "b",
      type: "complement",
      note: "국어에서 같은 소재를 다뤘어요",
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ linkStatus: "unchecked" });
  });

  test("delete-link on a missing pair is 404 LINK_NOT_FOUND", async () => {
    const res = await call({ action: "delete-link", fromId: "a", toId: "b" });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "LINK_NOT_FOUND" });
  });

  test("a link edit after the analysis started is 409 SESSION_LOCKED", async () => {
    m.loadSession.mockResolvedValue({ ...session(okState), current_step: 3 });
    const res = await call({
      action: "confirm-link",
      fromId: "core",
      toId: "a",
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "SESSION_LOCKED",
      detail:
        "분석을 시작한 뒤에는 활동을 바꿀 수 없어요. 파기하고 새로 시작해 주세요.",
    });
    expect(m.saveRecordLink).not.toHaveBeenCalled();
  });
});

describe("pick-records select", () => {
  test("lets the student pick up to N by hand even when the link check never ran", async () => {
    // step_state 가 비어 연계 판정이 pending 이어도 직접 고르는 상한은 N(500자면 7건)이다.
    m.loadActivityRecords.mockResolvedValue(
      ["core", "a", "b", "c", "d", "e"].map((id) => record(id)),
    );
    const res = await call({
      action: "select",
      coreId: "core",
      supportIds: ["a", "b", "c", "d", "e"],
    });
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("ok");
    expect(pickSelectResponseSchema.parse(res.body)).toMatchObject({
      maxSelect: 7,
      currentStep: 2,
    });
    expect(m.replaceSessionActivities).toHaveBeenCalledTimes(1);
    expect(m.updateSession).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      "s1",
      expect.objectContaining({ current_step: 2 }),
    );
  });

  test("keeps the student's own line on the list and counts it when the link check failed", async () => {
    const failedState = {
      steps: {
        link: {
          status: "failed",
          attempts: 1,
          startedAt: null,
          finishedAt: null,
          issues: [],
        },
      },
    };
    m.loadSession.mockResolvedValue(session(failedState));
    m.loadRecordLinks.mockResolvedValue([
      {
        fromId: "core",
        toId: "a",
        type: "complement",
        strength: "explicit",
        source: "student",
        confirmed: true,
        deleted: false,
        note: "같은 소재를 이어서 했어요",
        quoteFrom: null,
        quoteTo: null,
      },
    ]);
    const listed = await call({ action: "list" });
    expect(listed.body).toMatchObject({
      linkStatus: "unchecked",
      linkUnchecked: true,
    });
    expect((listed.body as { links: unknown[] }).links).toHaveLength(1);
    const picked = await call({
      action: "select",
      coreId: "core",
      supportIds: ["a", "b"],
    });
    expect(picked.body).toMatchObject({ excludedIds: ["b"] });
  });

  test("rejects a selection above N with the count in the message", async () => {
    m.loadSession.mockResolvedValue({ ...session(), target_chars: 210 });
    m.loadActivityRecords.mockResolvedValue(
      ["core", "a", "b", "c"].map((id) => record(id)),
    );
    const res = await call({
      action: "select",
      coreId: "core",
      supportIds: ["a", "b", "c"],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "TOO_MANY_SUPPORT",
      detail: "활동은 최대 3건까지 고를 수 있어요.",
    });
    expect(m.replaceSessionActivities).not.toHaveBeenCalled();
  });

  test("an unknown core is 400 UNKNOWN_ACTIVITY and nothing is saved", async () => {
    const res = await call({ action: "select", coreId: "zzz" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "UNKNOWN_ACTIVITY" });
    expect(m.replaceSessionActivities).not.toHaveBeenCalled();
  });

  test("warns when a picked support has no link to the others once the check is done", async () => {
    m.loadSession.mockResolvedValue(session(okState));
    const res = await call({
      action: "select",
      coreId: "core",
      supportIds: ["a"],
    });
    expect(pickSelectResponseSchema.parse(res.body)).toMatchObject({
      excludedIds: ["a"],
      warnings: ["다른 기록과 이어지는 지점을 찾지 못했어요"],
    });
  });
});

describe("pick-records manual", () => {
  const input = {
    activityName: " 로봇 제작 ",
    subjectOrArea: "물리학",
    gradeLabel: "고2",
    semester: 1,
    motive: "m",
    concept: "c",
    action: "a",
    method: "me",
    result: "r 3",
    role: "ro",
    limitation: "l",
    next: "n",
  };

  test("saves the manual activity as the core and moves to step 3", async () => {
    m.insertManualActivity.mockResolvedValue("new-id");
    const res = await call({ action: "manual", input });
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("ok");
    expect(pickManualResponseSchema.parse(res.body)).toEqual({
      activityRecordId: "new-id",
      selection: { coreId: "new-id", supportIds: [] },
      currentStep: 3,
    });
    expect(m.insertManualActivity.mock.calls[0]?.[1]).toMatchObject({
      profile_id: "admin-1",
      source_program: "manual",
      topic: "로봇 제작",
    });
    expect(m.replaceSessionActivities).toHaveBeenCalledTimes(1);
    expect(m.updateSession).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      "s1",
      expect.objectContaining({ current_step: 3 }),
    );
  });

  test("a blank activity name keeps ACTIVITY_NAME_REQUIRED and its message, before any lookup", async () => {
    const res = await call({
      action: "manual",
      input: { ...input, activityName: " " },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "ACTIVITY_NAME_REQUIRED",
      detail: "활동 이름을 입력해 주세요.",
    });
    expect(m.readSelfevalAccess).not.toHaveBeenCalled();
    expect(m.insertManualActivity).not.toHaveBeenCalled();
  });

  test("a blank subject keeps SUBJECT_REQUIRED and its message", async () => {
    const res = await call({
      action: "manual",
      input: { ...input, subjectOrArea: "" },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "SUBJECT_REQUIRED",
      detail: "과목이나 영역을 입력해 주세요.",
    });
  });

  test("a wrong grade is a 400 VALIDATION_FAILED problem", async () => {
    const res = await call({
      action: "manual",
      input: { ...input, gradeLabel: "고9" },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("pick-records guards", () => {
  test("without a token it is a 401 UNAUTHENTICATED problem with no-store", async () => {
    const res = await callRoute(route, {
      method: "POST",
      body: { sessionId: "s1", action: "list" },
      headers: { authorization: "" },
    });
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  test("anything but POST is a 405 with Allow", async () => {
    const res = await callRoute(route, { method: "GET" });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("POST");
  });

  test("a bad body shape is a 400 VALIDATION_FAILED problem before any lookup", async () => {
    for (const body of [
      { action: "list" },
      { sessionId: "s1", action: "nope" },
      { sessionId: "s1", action: "select", coreId: 1 },
    ]) {
      const res = await callRoute(route, { method: "POST", body });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: "VALIDATION_FAILED" });
    }
    expect(m.readSelfevalAccess).not.toHaveBeenCalled();
    expect(m.loadSession).not.toHaveBeenCalled();
  });

  test("without an entitlement it is 403 NO_ENTITLEMENT and the session is not read", async () => {
    m.readSelfevalAccess.mockResolvedValue({
      allowed: false,
      tenantReason: null,
    });
    const res = await call({ action: "list" });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "NO_ENTITLEMENT" });
    expect(m.loadSession).not.toHaveBeenCalled();
  });

  test("a missing session is 404 SESSION_NOT_FOUND", async () => {
    m.loadSession.mockResolvedValue(null);
    const res = await call({ action: "list" });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      code: "SESSION_NOT_FOUND",
      detail: "자기평가서 세션을 찾을 수 없어요.",
    });
  });

  test("a closed session is 409 SESSION_NOT_OPEN", async () => {
    m.loadSession.mockResolvedValue({ ...session(), status: "completed" });
    const res = await call({ action: "list" });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "SESSION_NOT_OPEN" });
  });

  test("an unexpected failure is a 500 problem with the route message", async () => {
    m.loadActivityRecords.mockRejectedValue(new Error("db down"));
    const res = await call({ action: "list" });
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({
      detail: "자기평가서 활동 선택에 실패했습니다.",
    });
  });
});

describe("pick-records reads", () => {
  /** 풀기 전에는 끝나지 않는 값. 읽기들이 서로 기다리지 않고 시작하는지 본다. */
  const held = <T>(value: T) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { promise: gate.then(() => value), release };
  };

  test("list: 활동, 사용한 활동, 선택, 연계 읽기를 함께 시작한다", async () => {
    const records = held([record("core"), record("a")]);
    const used = held(new Set<string>());
    const chosen = held([]);
    const links = held([]);
    m.loadActivityRecords.mockReturnValue(records.promise);
    m.loadUsedActivityIds.mockReturnValue(used.promise);
    m.loadSessionActivities.mockReturnValue(chosen.promise);
    m.loadRecordLinks.mockReturnValue(links.promise);

    const request = call({ action: "list" });
    await vi.waitFor(() => {
      expect(m.loadActivityRecords).toHaveBeenCalledTimes(1);
      expect(m.loadUsedActivityIds).toHaveBeenCalledTimes(1);
      expect(m.loadSessionActivities).toHaveBeenCalledTimes(1);
      expect(m.loadRecordLinks).toHaveBeenCalledTimes(1);
    });
    for (const gate of [records, used, chosen, links]) gate.release();

    expect((await request).status).toBe(200);
  });

  test("select: 후보와 연계 읽기를 함께 시작한다", async () => {
    const records = held([record("core"), record("a")]);
    const links = held([]);
    m.loadActivityRecords.mockReturnValue(records.promise);
    m.loadRecordLinks.mockReturnValue(links.promise);

    const request = call({
      action: "select",
      coreId: "core",
      supportIds: ["a"],
    });
    await vi.waitFor(() => {
      expect(m.loadActivityRecords).toHaveBeenCalledTimes(1);
      expect(m.loadRecordLinks).toHaveBeenCalledTimes(1);
    });
    records.release();
    links.release();

    expect((await request).status).toBe(200);
  });
});
