// POST /api/mentor-apply: 멘토 지원서 제출. 앞단 검사 순서, 한도, 항목 검증, 인증 소비, 업로드 객체 재검증, 고아 파일 정리, problem 모양.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  type ApplyDbState,
  createApplyDbState,
  createFakeApplyDb,
} from "#api/_lib/mentor-application/fakeApplyDb.testkit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as ApplyDbState }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeApplyDb(kit.state),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { mentorApply } from "#api/_routes/apply/mentor-apply.js";

const VALID = {
  name: "김멘토",
  birth_date: "20000229",
  gender: "여",
  phone: "010-1234-5678",
  email: "mentor@example.com",
  residence_region: "서울",
  university: "서울대학교",
  major: "교육학과",
  admission_year: "2020",
  enrollment_status: "재학",
  admission_history: "현역",
  final_admission_track: "수시",
  exam_results: "합격",
  highschool_region: "서울",
  highschool_name: "가온고",
  highschool_type: "일반고",
  gpa_average: "1.5",
  csat_summary: "",
  consult_fields: ["공부 방법", "진로\u00b7학과"],
  strongest_field_reason: "경험",
  consult_grades: ["고1"],
  weekly_capacity: "1~2회",
  available_timeslot: "평일 저녁",
  motivation: "동기",
  strengths: "강점",
  ineffective_method: "비효율",
  situation_answer: "상황",
  tutoring_experience: "",
  agree_terms: true,
  agree_privacy: true,
  agree_identity: true,
  agree_marketing: false,
  agree_ad: true,
  proof_file_path: "2026-12-01/123e4567-e89b-12d3-a456-426614174000.pdf",
  proof_file_name: "증빙.pdf",
};

const app = createRootApp().route("/api/mentor-apply", mentorApply);

const IP = { "x-forwarded-for": "203.0.113.9" };

const post = async (
  body: unknown,
  headers: Record<string, string> = {
    "content-type": "application/json",
    ...IP,
  },
  raw?: string,
) => {
  const res = await app.request("/api/mentor-apply", {
    method: "POST",
    headers,
    body: raw ?? JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.state = createApplyDbState();
  kit.state.verification = {
    id: "v1",
    verified_at: new Date().toISOString(),
  };
  kit.state.storageInfo = { size: 1000, contentType: "application/pdf" };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("POST /api/mentor-apply 성공", () => {
  test("저장하고 ok 없이 application_id 만 돌려준다", async () => {
    const r = await post(VALID);

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ application_id: "app-1" });
    expect(kit.state.consumed).toEqual(["v1"]);
    expect(kit.state.inserts[0]).toMatchObject({
      phone: "01012345678",
      request_ip: "203.0.113.9",
      admission_year: 2020,
      gpa_average: 1.5,
      csat_summary: null,
      agree_marketing: false,
      agree_ad: true,
    });
  });
});

describe("POST /api/mentor-apply 앞단 검사", () => {
  test("JSON 이 아니면 415 invalid_content_type", async () => {
    const r = await post(VALID, { "content-type": "text/plain", ...IP });

    expect(r.status).toBe(415);
    expect(r.res.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(r.body).toMatchObject({
      detail: "application/json 으로 보내 주세요.",
      code: "invalid_content_type",
    });
    expect(r.body).not.toHaveProperty("ok");
  });

  test("본문이 192KB 를 넘으면 413 payload_too_large", async () => {
    const r = await post(VALID, {
      "content-type": "application/json",
      "content-length": String(192 * 1024 + 1),
      ...IP,
    });

    expect(r.status).toBe(413);
    expect(r.body).toMatchObject({ code: "payload_too_large" });
  });

  test("본문이 객체가 아니면 400 invalid_payload", async () => {
    const r = await post([1, 2]);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      detail: "요청 본문을 읽을 수 없습니다.",
      code: "invalid_payload",
    });
  });

  test("휴대폰 번호 형식이 틀리면 400 invalid_phone 이고 field 는 phone 이다", async () => {
    const r = await post({ ...VALID, phone: "12" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "invalid_phone", field: "phone" });
  });

  test("x-forwarded-for 가 없으면 한도를 건너뛰지 않고 400 client_ip_missing 으로 막는다", async () => {
    const r = await post(VALID, { "content-type": "application/json" });

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "client_ip_missing" });
    expect(kit.state.events).toEqual([]);
  });
});

describe("POST /api/mentor-apply 한도", () => {
  test("60초 안의 직전 제출은 429 submit_cooldown 과 남은 초를 준다", async () => {
    kit.state.latestSubmit = { created_at: new Date().toISOString() };

    const r = await post(VALID);

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      detail: "잠시 후 다시 시도해 주세요.",
      code: "submit_cooldown",
    });
    expect(r.body.retry_after).toBeGreaterThan(0);
    expect(kit.state.inserts).toEqual([]);
  });

  test("번호 하루 3건이면 429 phone_daily_limit 이다", async () => {
    kit.state.submitCount = 3;

    const r = await post(VALID);

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({
      code: "phone_daily_limit",
      retry_after: 86400,
    });
  });

  test("소비된 인증(실패한 시도)이 많아도 같은 한도에 걸린다", async () => {
    kit.state.attemptCount = 3;

    const r = await post(VALID);

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ code: "phone_daily_limit" });
  });

  test("한도 읽기는 함께 시작하고 결과는 직전 제출, 번호, IP 순서로 본다", async () => {
    kit.state.latestSubmit = { created_at: new Date().toISOString() };
    kit.state.submitCount = 99;

    const r = await post(VALID);

    // 번호 한도도 넘었지만 먼저 보는 쿨다운이 응답을 정한다.
    expect(r.body).toMatchObject({ code: "submit_cooldown" });
    // 일곱 개 읽기가 모두 시작됐다(직전 제출 1, 번호 2, IP 4).
    expect(kit.state.events.filter((e) => e.startsWith("read:"))).toHaveLength(
      7,
    );
  });
});

describe("POST /api/mentor-apply 항목 검증", () => {
  test.each([
    [{ name: "" }, 400, "missing_field", "name"],
    [{ name: "가".repeat(51) }, 400, "too_long", "name"],
    [{ email: "x" }, 400, "invalid_field", "email"],
    [{ birth_date: "20300101" }, 400, "invalid_field", "birth_date"],
    [{ admission_year: "1980" }, 400, "invalid_field", "admission_year"],
    [{ gpa_average: "10" }, 400, "invalid_field", "gpa_average"],
    [{ gender: "무" }, 400, "invalid_option", "gender"],
    [
      { consult_fields: ["없는 분야"] },
      400,
      "invalid_option",
      "consult_fields",
    ],
    [{ agree_privacy: false }, 400, "agreement_required", "agree_privacy"],
    [{ proof_file_path: "" }, 400, "file_required", "proof_file"],
    [{ proof_file_path: "../x.pdf" }, 400, "invalid_file_path", "proof_file"],
  ])("%j 는 %i %s field=%s", async (patch, status, code, field) => {
    const r = await post({ ...VALID, ...patch });

    expect(r.status).toBe(status);
    expect(r.body).toMatchObject({ code, field });
    expect(kit.state.consumed).toEqual([]);
    expect(kit.state.inserts).toEqual([]);
  });
});

describe("POST /api/mentor-apply 휴대폰 인증", () => {
  test("인증이 없으면 403 phone_not_verified 이고 field 는 없다", async () => {
    kit.state.verification = null;

    const r = await post(VALID);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      detail: "휴대폰 본인인증을 다시 진행해 주세요.",
      code: "phone_not_verified",
    });
    expect(r.body).not.toHaveProperty("field");
  });

  test("30분이 지난 인증은 403 phone_verification_expired", async () => {
    kit.state.verification = {
      id: "v1",
      verified_at: new Date(Date.now() - 31 * 60 * 1000).toISOString(),
    };

    const r = await post(VALID);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "phone_verification_expired" });
  });

  test("같은 인증을 동시에 쓴 두 번째 요청은 소비에 실패해 403 이다", async () => {
    kit.state.consumeRows = 0;

    const r = await post(VALID);

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "phone_not_verified" });
    expect(kit.state.inserts).toEqual([]);
  });

  test("인증 소비는 항목 검증 뒤, Storage 확인 앞에서 일어난다", async () => {
    await post(VALID);

    const events = kit.state.events;
    expect(events.indexOf("consume")).toBeGreaterThan(-1);
    expect(events.indexOf("consume")).toBeLessThan(events.indexOf("info"));
    expect(events.indexOf("info")).toBeLessThan(events.indexOf("insert"));
  });
});

describe("POST /api/mentor-apply 업로드 객체 재검증", () => {
  test("객체가 없으면 400 file_not_uploaded", async () => {
    kit.state.storageInfo = null;

    const r = await post(VALID);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({
      code: "file_not_uploaded",
      field: "proof_file",
    });
    expect(kit.state.removed).toEqual([]);
  });

  test("실제 크기가 50MB 를 넘으면 413 file_too_large 이고 객체를 지운다", async () => {
    kit.state.storageInfo = {
      size: 50 * 1024 * 1024 + 1,
      contentType: "application/pdf",
    };

    const r = await post(VALID);

    expect(r.status).toBe(413);
    expect(r.body).toMatchObject({
      detail: "첨부파일은 50MB 이하만 올릴 수 있습니다.",
      code: "file_too_large",
      field: "proof_file",
    });
    expect(kit.state.removed).toEqual([VALID.proof_file_path]);
  });

  test("MIME 이 확장자와 다르면 415 file_type_not_allowed 이고 객체를 지운다", async () => {
    kit.state.storageInfo = { size: 1000, contentType: "image/png" };

    const r = await post(VALID);

    expect(r.status).toBe(415);
    expect(r.body).toMatchObject({ code: "file_type_not_allowed" });
    expect(kit.state.removed).toEqual([VALID.proof_file_path]);
  });
});

describe("POST /api/mentor-apply 저장 실패", () => {
  test("검증까지 끝난 파일은 insert 가 실패하면 지우고 500 unknown 으로 답한다", async () => {
    kit.state.insertError = new Error("db down");

    const r = await post(VALID);

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({
      detail: "지원서 제출 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      code: "unknown",
    });
    expect(kit.state.removed).toEqual([VALID.proof_file_path]);
  });
});

describe("POST /api/mentor-apply 메서드", () => {
  test("GET 은 405 이고 Allow 는 POST 다", async () => {
    const res = await app.request("/api/mentor-apply", { method: "GET" });

    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});
