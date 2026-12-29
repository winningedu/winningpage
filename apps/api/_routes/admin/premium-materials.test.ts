// /api/admin/premium-materials: 본사가 자료를 올리고, 보고, 내려받고, 지운다(MTR-004, RPT-004~007).

import { STUDENT_RECORD_NAME_MESSAGE } from "@winning/shared/common/studentRecord.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeStorage } from "#api/_lib/admin-uploads/storageTestKit.js";
import {
  argsOf,
  callRoute,
  createAdminFake,
  type Query,
  queriesOn,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

// 감사 행까지 보려고 setup 의 감사 끄기를 되돌린다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({ admin: null as unknown }));

const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));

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

describe("올리기 완료", () => {
  const STUDENT = "11111111-1111-4111-8111-111111111111";
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const ROUND = "33333333-3333-4333-8333-333333333333";
  const UUID = "44444444-4444-4444-8444-444444444444";
  const NAME = `${UUID}.admin1.report.pdf`;
  const PATH = `${STUDENT}/${UUID}.pdf`;
  const BUCKET = "premium-materials";
  const PDF = "%PDF-1.7";

  const ROW = {
    id: "55555555-5555-4555-8555-555555555555",
    kind: "정기",
    item: "내신결과 상담",
    round_id: ROUND,
    round: { round: 2 },
    file_name: "결과.pdf",
    size_bytes: 8,
    format: "pdf",
    created_at: "2026-07-01T00:00:00+00:00",
  };
  /** fn_premium_add_material 처럼 같은 경로는 처음 행을 돌려주고 다른 학생이면 거절한다. */
  const saved = new Map<string, unknown>();
  let added: Record<string, unknown>[];
  let pathUsed: boolean;

  beforeEach(() => {
    saved.clear();
    added = [];
    pathUsed = false;
    storage.put(TMP, { name: NAME, body: PDF });
    tables.premium_rounds = () => ({
      data: { id: ROUND },
      error: null,
    });
    tables.premium_materials = (query) =>
      query.calls.some((call) => call.args[0] === "storage_path")
        ? { data: pathUsed ? [{ id: ROW.id }] : [], error: null }
        : { data: ROW, error: null };
    rpcs.fn_premium_add_material = (args) => {
      added.push(args);
      const path = args.p_storage_path as string;
      const owner = saved.get(path);
      if (owner && owner !== args.p_student) {
        return {
          error: { code: "WC190", message: "premium_material_path_taken" },
        };
      }
      saved.set(path, args.p_student);
      return {
        data: [
          { material_id: ROW.id, created: !owner, notification_ids: ["n1"] },
        ],
        error: null,
      };
    };
  });

  const body = (over: Record<string, unknown> = {}) => ({
    studentId: STUDENT,
    kind: "정기",
    item: "내신결과 상담",
    roundId: ROUND,
    fileName: "결과.pdf",
    tempName: NAME,
    ...over,
  });
  const complete = (over?: Record<string, unknown>) =>
    call("", { method: "POST", body: body(over) });

  test("자료 버킷에 저장하고 DB 함수에 실제 크기와 원래 이름을 넘긴다", async () => {
    setup();
    const res = await complete();
    expect(res).toMatchObject({ status: 201 });
    expect(res.body).toEqual({
      id: ROW.id,
      kind: "정기",
      item: "내신결과 상담",
      roundId: ROUND,
      round: 2,
      fileName: "결과.pdf",
      sizeBytes: 8,
      format: "pdf",
      createdAt: "2026-07-01T00:00:00.000Z",
    });
    expect(storage.names(BUCKET)).toEqual([PATH]);
    expect(storage.names(TMP)).toEqual([]);
    expect(added).toEqual([
      expect.objectContaining({
        p_actor: "admin-1",
        p_student: STUDENT,
        p_kind: "정기",
        p_round: ROUND,
        p_item: "내신결과 상담",
        p_file_name: "결과.pdf",
        p_storage_path: PATH,
        p_size_bytes: 8,
        p_format: "pdf",
      }),
    ]);
  });

  test("돌려받은 알림 행으로 알림톡을 보내되 벤더 응답을 기다리지 않고 201 이다", async () => {
    outbound.fetch.mockReset().mockReturnValue(new Promise(() => {}));
    tables.premium_notifications = () => ({
      data: [
        {
          recipient_id: STUDENT,
          student_id: STUDENT,
          designation_id: "d1",
          notification_id: "N-06",
          event_key: `N-06:${STUDENT}:${ROW.id}`,
        },
      ],
      error: null,
    });
    tables.profiles = () => ({ data: { name: "김하늘" }, error: null });
    tables.premium_designations = () => ({
      data: { phone: "01000000001" },
      error: null,
    });
    setup();
    expect((await complete()).status).toBe(201);
    await vi.waitFor(() => expect(outbound.fetch).toHaveBeenCalledTimes(1));
    const sent = new URLSearchParams(outbound.fetch.mock.calls[0]?.[1].body);
    expect(sent.get("receiver_1")).toBe("01000000001");
    expect(sent.get("tpl_code")).toBe("winning");
    expect(sent.get("message_1")).toContain("김하늘 학생의");
  });

  test("확인 뒤에 임시 파일이 바뀌어도 확인한 내용을 서버가 정한 형식으로 저장한다", async () => {
    setup();
    storage.put(TMP, { name: NAME, body: PDF, contentType: "text/html" });
    const from = storage.storage.from;
    storage.storage.from = (bucket) => {
      const api = from(bucket);
      if (bucket !== TMP) return api;
      // 확인용으로 내려받은 직후 같은 서명 주소로 다른 내용이 올라온다.
      const download: typeof api.download = async (path) => {
        const result = await api.download(path);
        storage.put(TMP, { name: NAME, body: "<script></script>" });
        return result;
      };
      return { ...api, download };
    };
    expect((await complete()).status).toBe(201);
    const stored = await from(BUCKET).download(PATH);
    expect(await stored.data?.text()).toBe(PDF);
    expect(stored.data?.type).toBe("application/pdf");
    expect(storage.names(TMP)).toEqual([]);
  });

  test("임시 파일을 지우지 못해도 완료하고 로그만 남긴다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    storage.failures.push({ bucket: TMP, op: "remove" });
    setup();
    expect((await complete()).status).toBe(201);
    expect(log).toHaveBeenCalledWith(
      "premium temp file cleanup failed",
      "storage error",
    );
    log.mockRestore();
  });

  test("자료 버킷에 저장하지 못하면 500 이고 임시 파일을 둔다", async () => {
    storage.failures.push({ bucket: BUCKET, op: "upload" });
    setup();
    expect((await complete()).status).toBe(500);
    expect(storage.names(TMP)).toEqual([NAME]);
    expect(added).toEqual([]);
  });

  test("대문자 학생 id 도 저장 경로는 소문자 폴더다", async () => {
    const id = "aaaaaaaa-1111-4111-8111-111111111111";
    setup();
    expect((await complete({ studentId: id.toUpperCase() })).status).toBe(201);
    expect(storage.names(BUCKET)).toEqual([`${id}/${UUID}.pdf`]);
  });

  test("동시에 두 번 완료해도 같은 자료를 돌려준다", async () => {
    setup();
    const results = await Promise.all([complete(), complete()]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0]?.body).toEqual(results[1]?.body);
    expect(storage.names(BUCKET)).toEqual([PATH]);
  });

  test("같은 임시 이름에 다른 학생 id 를 넣으면 거절하고 처음 학생의 파일을 둔다", async () => {
    setup();
    await complete();
    const res = await complete({ studentId: OTHER });
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).not.toContain(ROW.id);
    expect(storage.names(BUCKET)).toEqual([PATH]);
  });

  test.each([
    ["종류가 다른", { kind: "옵션" }],
    ["항목이 다른", { item: "연간 성장결과" }],
    ["회차가 다른", { round_id: OTHER }],
    ["이미 숨긴", null],
  ])("돌아온 행이 %s 자료면 409 이고 파일을 둔다", async (_label, over) => {
    tables.premium_materials = (query) => ({
      data:
        over === null &&
        query.calls.some((c) => c.method === "is" && c.args[0] === "hidden_at")
          ? null
          : { ...ROW, ...over },
      error: null,
    });
    setup();
    const res = await complete();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "PREMIUM_MATERIAL_REJECTED" });
    expect(storage.names(BUCKET)).toEqual([PATH]);
  });

  test("남이 올린 임시 이름은 403 이고 아무것도 옮기지 않는다", async () => {
    setup();
    const theirs = `${UUID}.admin2.report.pdf`;
    storage.put(TMP, { name: theirs, body: PDF });
    expect((await complete({ tempName: theirs })).status).toBe(403);
    expect(storage.calls).toEqual([]);
    expect(added).toEqual([]);
  });

  test.each([
    ["형식이 아닌 임시 이름", { tempName: "../a.pdf" }],
    ["원래 이름의 확장자가 임시 이름과 다름", { fileName: "결과.png" }],
    ["안내문에 회차", { kind: "안내문", item: "학교" }],
    ["정기에 회차 없음", { roundId: null }],
    ["항목의 종류와 다른 kind", { kind: "옵션" }],
    ["상수에 없는 item", { item: "결과.pdf" }],
  ])("%s 은 400 이다", async (_label, over) => {
    setup();
    expect((await complete(over)).status).toBe(400);
    expect(added).toEqual([]);
    expect(storage.names(TMP)).toEqual([NAME]);
  });

  test("회차의 항목이나 학생이 다르면 400 이다", async () => {
    tables.premium_rounds = () => ({ data: null, error: null });
    setup();
    expect((await complete()).status).toBe(400);
    expect(added).toEqual([]);
  });

  test.each([
    ["내용이 다른 파일", "plain text"],
    ["20MB 를 넘는 안내문", `%PDF-${"a".repeat(20 * 1024 * 1024)}`],
  ])("%s 은 임시 파일을 지우고 거절한다", async (_label, content) => {
    setup();
    storage.put(TMP, { name: NAME, body: content });
    const res = await complete({
      kind: "안내문",
      item: "학교",
      roundId: null,
    });
    expect(res.status).toBe(400);
    expect(storage.names(TMP)).toEqual([]);
    expect(storage.names(BUCKET)).toEqual([]);
    expect(added).toEqual([]);
  });

  test.each([
    ["안내문", "학교", null, 20],
    ["정기", "내신결과 상담", ROUND, 50],
  ])(
    "%s 임시 파일의 크기가 한도를 넘으면 내려받지 않고 거절한다",
    async (kind, item, roundId, mb) => {
      storage.put(TMP, { name: NAME, body: PDF, size: mb * 1024 * 1024 + 1 });
      setup();
      const res = await complete({ kind, item, roundId });
      expect(res.status).toBe(400);
      expect(storage.calls.map((c) => c.op)).not.toContain("download");
      expect(storage.names(TMP)).toEqual([]);
      expect(added).toEqual([]);
    },
  );

  test("임시 파일도 옮긴 파일도 없으면 409 UPLOAD_EXPIRED 다", async () => {
    setup();
    const res = await complete({ tempName: `${OTHER}.admin1.gone.pdf` });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "UPLOAD_EXPIRED" });
  });

  test.each([
    ["42501", "premium_forbidden", 403],
    ["WC190", "premium_round_invalid", 409],
    ["22023", "premium_invalid_input", 400],
  ])(
    "DB 가 %s 로 거절하면 저장한 파일을 지운다",
    async (code, message, status) => {
      rpcs.fn_premium_add_material = () => ({ error: { code, message } });
      setup();
      expect((await complete()).status).toBe(status);
      expect(storage.names(BUCKET)).toEqual([]);
    },
  );

  test("거절인지 알 수 없는 오류면 파일을 두고 같은 요청을 다시 보내면 끝난다", async () => {
    const add = rpcs.fn_premium_add_material;
    rpcs.fn_premium_add_material = () => ({
      error: { code: "XX000", message: "connection lost" },
    });
    setup();
    expect((await complete()).status).toBe(500);
    expect(storage.names(BUCKET)).toEqual([PATH]);
    rpcs.fn_premium_add_material = add as NonNullable<typeof add>;
    setup();
    expect((await complete()).status).toBe(201);
    expect(added).toEqual([
      expect.objectContaining({ p_storage_path: PATH, p_size_bytes: 8 }),
    ]);
  });

  test("다른 자료 행이 그 경로를 쓰면 지우지 않는다", async () => {
    pathUsed = true;
    rpcs.fn_premium_add_material = () => ({
      error: { code: "WC190", message: "premium_material_path_taken" },
    });
    setup();
    expect((await complete()).status).toBe(409);
    expect(storage.names(BUCKET)).toEqual([PATH]);
  });

  test.each<[string, Record<string, unknown>, string]>([
    [
      "형식이 아닌 임시 이름",
      { tempName: "../a.pdf" },
      "올바르지 않은 업로드예요.",
    ],
    [
      "남이 올린 임시 이름",
      { tempName: `${UUID}.admin2.report.pdf` },
      "직접 올린 파일만 등록할 수 있어요.",
    ],
  ])("%s 의 거절 문장은 해요체다", async (_label, over, detail) => {
    setup();
    expect((await complete(over)).body).toMatchObject({ detail });
  });

  test("내용이나 크기가 맞지 않는 파일의 거절 문장은 해요체다", async () => {
    setup();
    storage.put(TMP, { name: NAME, body: "plain text" });
    expect((await complete()).body).toMatchObject({
      detail: "올릴 수 없는 파일 형식이에요.",
    });
    storage.put(TMP, { name: NAME, body: PDF, size: 51 * 1024 * 1024 });
    expect((await complete()).body).toMatchObject({
      detail: "파일이 너무 커요.",
    });
  });

  test("없는 회차의 거절 문장은 해요체다", async () => {
    tables.premium_rounds = () => ({ data: null, error: null });
    setup();
    expect((await complete()).body).toMatchObject({
      detail: "등록된 회차가 아니에요.",
    });
  });

  test.each([
    ["42501", "premium_forbidden", "이 학생의 자료를 올릴 수 없어요."],
    ["22023", "premium_invalid_input", "입력한 값을 확인해 주세요."],
    ["WC190", "premium_inactive_account", "탈퇴한 계정이에요."],
    ["WC190", "premium_not_designated", "프리미엄 회원이 아니에요."],
    ["WC190", "premium_round_invalid", "등록된 회차가 아니에요."],
    [
      "WC190",
      "premium_material_path_taken",
      "이미 사용한 파일이에요. 파일을 다시 올려 주세요.",
    ],
  ])("DB 거절 %s %s 의 문장은 해요체다", async (code, message, detail) => {
    rpcs.fn_premium_add_material = () => ({ error: { code, message } });
    setup();
    expect((await complete()).body).toMatchObject({ detail });
  });

  test.each([
    ["권한 없는 관리자", null, "none"],
    ["콘솔 대행 중인 본사 관리자", "edit", "hq_proxy"],
  ])("%s 는 403 이고 옮기지 않는다", async (_label, level, consoleKind) => {
    setup(level, consoleKind);
    expect((await complete()).status).toBe(403);
    expect(storage.names(TMP)).toEqual([NAME]);
    expect(added).toEqual([]);
  });
});

describe("목록, 내려받기, 지우기", () => {
  const STUDENT = "11111111-1111-4111-8111-111111111111";
  const ID = "55555555-5555-4555-8555-555555555555";
  const PATH = `${STUDENT}/44444444-4444-4444-8444-444444444444.pdf`;
  const BUCKET = "premium-materials";
  const ROW = {
    id: ID,
    kind: "안내문",
    item: "수시면접",
    round_id: null,
    round: null,
    file_name: "면접 안내.pdf",
    size_bytes: 8,
    format: "pdf",
    created_at: "2026-07-01T00:00:00+00:00",
    student_id: STUDENT,
    storage_path: PATH,
  };

  const rows =
    (data: unknown): Respond =>
    () => ({ data, error: null });

  beforeEach(() => {
    storage.put(BUCKET, { name: PATH });
  });

  test("목록은 학생 하나와 숨기지 않은 자료로 DB 에서 거르고 경로와 주소를 싣지 않는다", async () => {
    tables.premium_materials = rows([ROW]);
    setup("view");
    const res = await call("", { query: { studentId: STUDENT } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          id: ID,
          kind: "안내문",
          item: "수시면접",
          roundId: null,
          round: null,
          fileName: "면접 안내.pdf",
          sizeBytes: 8,
          format: "pdf",
          createdAt: "2026-07-01T00:00:00.000Z",
        },
      ],
    });
    const [query] = queriesOn(fake, "premium_materials");
    expect(query?.calls).toEqual(
      expect.arrayContaining([
        { method: "eq", args: ["student_id", STUDENT] },
        { method: "is", args: ["hidden_at", null] },
      ]),
    );
  });

  test("내려받기는 600초짜리 첨부 주소이고 원래 이름을 싣는다", async () => {
    tables.premium_materials = rows(ROW);
    setup("view");
    const res = await call(`/${ID}/download`);
    expect(res.status).toBe(200);
    expect(storage.calls).toEqual([
      { bucket: BUCKET, op: "createSignedUrl", args: [PATH, 600] },
    ]);
    const url = new URL((res.body as { url: string }).url);
    expect(url.searchParams.get("download")).toBe("면접 안내.pdf");
  });

  test.each([
    ["내려받기", `/${ID}/download`, {}],
    ["목록", "", { query: { studentId: STUDENT } }],
  ])("%s 감사 행의 대상은 학생이다", async (_label, path, request) => {
    tables.premium_materials = rows(path ? ROW : [ROW]);
    setup("view");
    expect((await call(path, request)).status).toBe(200);
    await vi.waitFor(() =>
      expect(queriesOn(fake, "admin_access_logs")).toHaveLength(1),
    );
    const [log] = queriesOn(fake, "admin_access_logs");
    const row = argsOf(log as Query, "insert")?.[0];
    expect(row).toMatchObject({ target_id: STUDENT });
    expect(JSON.stringify(row)).not.toContain("pdf");
  });

  test("지우기는 파일을 두고 숨김 시각만 적고 delete 감사 행에 파일 이름을 남기지 않는다", async () => {
    tables.premium_materials = (query) => ({
      data: query.calls.some((c) => c.method === "update") ? [{ id: ID }] : ROW,
      error: null,
    });
    setup();
    const res = await call(`/${ID}`, { method: "DELETE" });
    expect(res.status).toBe(204);
    expect(storage.calls).toEqual([]);
    const query = queriesOn(fake, "premium_materials")[1];
    expect(argsOf(query as Query, "update")?.[0]).toEqual({
      hidden_at: expect.stringMatching(/Z$/),
    });
    expect(query?.calls).toEqual(
      expect.arrayContaining([
        { method: "eq", args: ["id", ID] },
        { method: "is", args: ["hidden_at", null] },
      ]),
    );
    await vi.waitFor(() =>
      expect(queriesOn(fake, "admin_access_logs")).toHaveLength(1),
    );
    const [log] = queriesOn(fake, "admin_access_logs");
    const row = argsOf(log as Query, "insert")?.[0];
    expect(row).toMatchObject({ action: "delete", target_id: STUDENT });
    expect(JSON.stringify(row)).not.toContain("pdf");
  });

  test("숨긴 자료나 없는 자료는 내려받기와 지우기가 404 다", async () => {
    tables.premium_materials = (query) => ({
      data: query.calls.some((c) => c.method === "update") ? [] : null,
      error: null,
    });
    setup();
    expect((await call(`/${ID}/download`)).status).toBe(404);
    expect((await call(`/${ID}`, { method: "DELETE" })).status).toBe(404);
    expect(storage.calls).toEqual([]);
    const [read] = queriesOn(fake, "premium_materials");
    expect(read?.calls).toContainEqual({
      method: "is",
      args: ["hidden_at", null],
    });
  });

  test.each([
    ["권한 없는 관리자", null, "none"],
    ["보기 권한만 있는 관리자", "view", "none"],
    ["콘솔 대행 중인 본사 관리자", "edit", "hq_proxy"],
  ])("%s 는 지울 수 없다", async (_label, level, consoleKind) => {
    setup(level, consoleKind);
    expect((await call(`/${ID}`, { method: "DELETE" })).status).toBe(403);
    expect(queriesOn(fake, "premium_materials")).toEqual([]);
  });
});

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

  test.each([
    ["주소 발급", "/upload-url", { fileName: "생기부.pdf" }],
    [
      "올리기 완료",
      "",
      {
        studentId: "11111111-1111-4111-8111-111111111111",
        kind: "안내문",
        item: "학교",
        roundId: null,
        fileName: "생기부.pdf",
        tempName: "44444444-4444-4444-8444-444444444444.admin1.report.pdf",
      },
    ],
  ])(
    "생활기록부 이름은 %s 에서 400 이고 저장소를 부르지 않는다",
    async (_label, path, body) => {
      setup();
      const res = await call(path, { method: "POST", body });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        errors: [{ path: "fileName", message: STUDENT_RECORD_NAME_MESSAGE }],
      });
      expect(storage.calls).toEqual([]);
      expect(fake.rpcCalls.map((rpc) => rpc.name)).not.toContain(
        "fn_premium_add_material",
      );
    },
  );

  test("올릴 수 없는 형식의 거절 문장은 해요체다", async () => {
    setup();
    const res = await call("/upload-url", {
      method: "POST",
      body: { fileName: "a.exe" },
    });
    expect(res.body).toMatchObject({ detail: "올릴 수 없는 파일 형식이에요." });
  });
});
