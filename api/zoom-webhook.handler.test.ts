// Zoom 웹훅 진입 함수(Hono). 서명 검증이 본문 해석보다 먼저이고, CRC 는 DB 없이 바로 답한다.
// 오류는 problem 바디(code 포함), 성공 이벤트는 204 다.

import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import zoom from "./zoom-webhook.js";

const SECRET = "test-secret-token";
const URL_PATH = "https://example.com/api/zoom-webhook";

const nowSeconds = () => String(Math.floor(Date.now() / 1000));

function sign(rawBody: string, timestamp: string, secret = SECRET) {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`v0:${timestamp}:${rawBody}`, "utf8")
    .digest("hex");
  return `v0=${digest}`;
}

function send(
  rawBody: string,
  options: {
    timestamp?: string | null;
    signature?: string | null;
    method?: string;
  } = {},
) {
  const timestamp =
    options.timestamp === undefined ? nowSeconds() : options.timestamp;
  const signature =
    options.signature === undefined
      ? sign(rawBody, timestamp ?? "")
      : options.signature;
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (timestamp !== null) headers["x-zm-request-timestamp"] = timestamp;
  if (signature !== null) headers["x-zm-signature"] = signature;
  const method = options.method ?? "POST";
  return zoom.fetch(
    new Request(URL_PATH, {
      method,
      headers,
      ...(method === "POST" ? { body: rawBody } : {}),
    }),
  );
}

beforeEach(() => {
  vi.stubEnv("ZOOM_WEBHOOK_SECRET_TOKEN", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("zoom-webhook CRC", () => {
  test("endpoint.url_validation 은 plainToken 과 HMAC hex 를 200 으로 돌려준다", async () => {
    const raw = JSON.stringify({
      event: "endpoint.url_validation",
      payload: { plainToken: "abc123" },
    });
    const res = await send(raw);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      plainToken: "abc123",
      encryptedToken: crypto
        .createHmac("sha256", SECRET)
        .update("abc123", "utf8")
        .digest("hex"),
    });
  });
});

describe("zoom-webhook 서명 거부", () => {
  const crcBody = JSON.stringify({
    event: "endpoint.url_validation",
    payload: { plainToken: "abc123" },
  });

  test.each([
    ["서명이 틀림", { signature: "v0=deadbeef" }, "Invalid signature"],
    ["서명 헤더 없음", { signature: null }, "Unsigned request"],
    ["타임스탬프 헤더 없음", { timestamp: null }, "Unsigned request"],
    [
      "10분 지난 타임스탬프",
      {
        timestamp: String(Math.floor(Date.now() / 1000) - 600),
      },
      "Stale request",
    ],
  ])("%s 는 401 problem 이다", async (_name, options, detail) => {
    const res = await send(crcBody, options);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({
      status: 401,
      detail,
      code: "UNAUTHENTICATED",
    });
  });

  test("서명이 틀리면 본문이 깨진 JSON 이어도 파싱 전에 401 이다", async () => {
    const res = await send("{not json", { signature: "v0=deadbeef" });
    expect(res.status).toBe(401);
  });

  test("본문이 한 글자 바뀌면 거부한다", async () => {
    const timestamp = nowSeconds();
    const res = await send(crcBody.replace("abc123", "abc124"), {
      timestamp,
      signature: sign(crcBody, timestamp),
    });
    expect(res.status).toBe(401);
  });

  test("Secret Token 이 없으면 500 이고 서명을 보지 않는다", async () => {
    vi.stubEnv("ZOOM_WEBHOOK_SECRET_TOKEN", "");
    const res = await send(crcBody);
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({
      detail: "Not configured",
      code: "INTERNAL_ERROR",
    });
  });

  test("POST 외 메서드는 Allow 가 있는 405 다", async () => {
    const res = await send("", { method: "GET" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});

describe("zoom-webhook 본문과 이벤트", () => {
  test("서명이 맞아도 깨진 JSON 은 400 이다", async () => {
    const res = await send("{not json");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      detail: "Invalid JSON",
      code: "VALIDATION_FAILED",
    });
  });

  test("서명은 보낸 바이트 그대로 검증한다(공백과 유니코드 이스케이프 보존)", async () => {
    const raw =
      '{ "payload" : {"object":{"id":"1","topic":"\\u00e9\\u7a0b"}},  "event":"meeting.ended" }';
    const res = await send(raw);
    expect(res.status).toBe(204);
  });

  test("plainToken 이 없는 url_validation 은 400 이다", async () => {
    const res = await send(
      JSON.stringify({ event: "endpoint.url_validation", payload: {} }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ detail: "Missing plainToken" });
  });

  test.each([
    "meeting.ended",
    "meeting.participant_joined",
    "meeting.participant_left",
    "recording.completed",
  ])("%s 는 204 로 닫는다", async (event) => {
    const res = await send(
      JSON.stringify({ event, payload: { object: { id: "1" } } }),
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
  });
});
