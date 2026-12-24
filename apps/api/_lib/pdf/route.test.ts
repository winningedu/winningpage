// POST /api/report-pdf 계약 검증: 인증(폼 token 필드), 입력 거절 순서, 오류 모양(폼은 HTML 페이지, 그 밖은 problem), PDF 응답 헤더.
// 브라우저 렌더는 mock 이다(실제 렌더는 scripts/dev/report-pdf-smoke.mts).

import { beforeEach, describe, expect, test, vi } from "vitest";

const kit = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  render: vi.fn(),
  clientCreated: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => {
    kit.clientCreated();
    return { auth: { getUser: kit.getUser }, rpc: kit.rpc };
  },
}));

vi.mock("#api/_lib/pdf/render.js", () => ({ renderReportPdf: kit.render }));

import { createRootApp } from "#api/_lib/hono/root.js";
import { RenderQueueTimeoutError } from "#api/_lib/pdf/report.js";
import { reportPdf } from "#api/_lib/pdf/route.js";

const app = createRootApp().route("/api/report-pdf", reportPdf);

const VALID = {
  html: "<html><body>리포트</body></html>",
  filename: "성장 리포트",
  token: "t-ok",
  baseUrl: "https://winningpage.vercel.app",
};

let userSeq = 0;

beforeEach(() => {
  vi.clearAllMocks();
  userSeq += 1;
  kit.getUser.mockResolvedValue({
    data: { user: { id: `user-${userSeq}` } },
    error: null,
  });
  kit.rpc.mockResolvedValue({ error: null });
  kit.render.mockResolvedValue(Buffer.from("%PDF-1.4 test"));
});

function post(fields: Record<string, string>, as: "form" | "json" = "form") {
  return app.request("/api/report-pdf", {
    method: "POST",
    headers: {
      "content-type":
        as === "form"
          ? "application/x-www-form-urlencoded"
          : "application/json",
      referer: "https://winningpage.vercel.app/services/goal",
      "x-forwarded-for": "203.0.113.7",
    },
    body:
      as === "form"
        ? new URLSearchParams(fields).toString()
        : JSON.stringify(fields),
  });
}

describe("성공", () => {
  test("PDF 바이너리와 다운로드 헤더를 돌려준다", async () => {
    const response = await post(VALID);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-length")).toBe("13");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(response.headers.get("content-disposition")).toContain(".pdf");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe(
      "%PDF-1.4 test",
    );
    expect(kit.getUser).toHaveBeenCalledWith("t-ok");
    expect(kit.render).toHaveBeenCalledOnce();
  });
});

describe("인증", () => {
  test("token 이 없으면 401 problem 이고 getUser 를 부르지 않는다", async () => {
    const response = await post({ ...VALID, token: "" }, "json");

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(await response.json()).toMatchObject({
      status: 401,
      detail: "로그인이 필요합니다.",
      code: "UNAUTHENTICATED",
    });
    expect(kit.getUser).not.toHaveBeenCalled();
  });

  test("토큰 검증이 실패하면 401 이다", async () => {
    kit.getUser.mockResolvedValue({ data: { user: null }, error: {} });
    const response = await post(VALID, "json");

    expect(response.status).toBe(401);
    expect((await response.json()).detail).toBe("로그인이 필요합니다.");
    expect(kit.render).not.toHaveBeenCalled();
  });
});

describe("IP 한도", () => {
  test("IP 가 한도를 넘으면 429 이고 토큰 검증(getUser)을 부르지 않는다", async () => {
    kit.rpc.mockResolvedValue({ error: { code: "WC109", message: "limit" } });
    const response = await post(VALID, "json");

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      detail: "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.",
      code: "REPORT_PDF_RATE_LIMITED",
    });
    expect(kit.getUser).not.toHaveBeenCalled();
  });

  test("한도 안이면 report-pdf 범위 60회 1분으로 세고 getUser 로 넘어간다", async () => {
    const response = await post(VALID, "json");

    expect(response.status).toBe(200);
    expect(kit.rpc).toHaveBeenCalledWith("fn_take_ip_attempt", {
      p_scope: "report-pdf",
      p_ip: "203.0.113.7",
      p_max: 60,
      p_window_seconds: 60,
    });
    expect(kit.getUser).toHaveBeenCalledWith("t-ok");
  });

  test("폼 요청이 한도를 넘으면 HTML 429 페이지다", async () => {
    kit.rpc.mockResolvedValue({ error: { code: "WC109", message: "limit" } });
    const response = await post(VALID);

    expect(response.status).toBe(429);
    expect(response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
    expect(await response.text()).toContain(
      "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요. (429)",
    );
    expect(kit.getUser).not.toHaveBeenCalled();
  });

  test("한도 조회가 DB 오류로 실패하면 500 이고 getUser 를 부르지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.rpc.mockResolvedValue({ error: { code: "XX000", message: "db down" } });
    const response = await post(VALID, "json");

    expect(response.status).toBe(500);
    expect(kit.getUser).not.toHaveBeenCalled();
  });
});

describe("IP 확인", () => {
  test("클라이언트 IP 를 알 수 없으면 400 이고 getUser 를 부르지 않는다", async () => {
    const response = await app.request("/api/report-pdf", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(VALID),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "CLIENT_IP_MISSING",
    });
    expect(kit.getUser).not.toHaveBeenCalled();
  });
});

describe("입력 거절", () => {
  test.each([
    ["html 이 비어 있다", { html: "" }, 400, "html이 비어 있습니다."],
    [
      "baseUrl 이 허용 목록 밖이다",
      { baseUrl: "https://evil.example" },
      400,
      "허용되지 않은 baseUrl입니다.",
    ],
    [
      "filename 이 비어 있다",
      { filename: "" },
      400,
      "filename이 비어 있습니다.",
    ],
  ])("%s", async (_name, patch, status, detail) => {
    const response = await post({ ...VALID, ...patch }, "json");

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({
      detail,
      code: "VALIDATION_FAILED",
    });
    expect(kit.render).not.toHaveBeenCalled();
  });

  test("html 이 3MB 를 넘으면 413 이다", async () => {
    const response = await post(
      { ...VALID, html: "a".repeat(3 * 1024 * 1024 + 1) },
      "json",
    );

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      detail: "요청 본문이 너무 큽니다.",
      code: "REPORT_PDF_PAYLOAD_TOO_LARGE",
    });
  });

  test("같은 사용자가 1분에 6번째 요청하면 429 이다", async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await post(VALID)).status).toBe(200);
    }
    const response = await post(VALID, "json");

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      detail: "요청이 너무 잦습니다. 1분 뒤 다시 시도해 주세요.",
      code: "REPORT_PDF_RATE_LIMITED",
    });
  });
});

describe("렌더 실패", () => {
  test("큐 대기 초과는 503", async () => {
    kit.render.mockRejectedValue(new RenderQueueTimeoutError());
    const response = await post(VALID, "json");

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      detail: "PDF 생성이 혼잡합니다. 잠시 후 다시 시도해 주세요.",
      code: "REPORT_PDF_RENDER_BUSY",
    });
  });

  test("그 밖의 렌더 오류는 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.render.mockRejectedValue(new Error("boom"));
    const response = await post(VALID, "json");

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      detail: "PDF 생성 중 오류가 발생했습니다.",
      code: "INTERNAL_ERROR",
    });
  });
});

describe("폼 요청의 오류는 HTML 페이지", () => {
  test("상태, 문구, 돌아가기(Referer)를 담는다", async () => {
    const response = await post({ ...VALID, token: "" });

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
    const body = await response.text();
    expect(body).toContain("로그인이 필요합니다. (401)");
    expect(body).toContain(
      'href="https://winningpage.vercel.app/services/goal"',
    );
  });
});

describe("메서드", () => {
  test.each(["GET", "HEAD", "PUT"])(
    "%s 는 일을 하기 전에 405 이다",
    async (method) => {
      const response = await app.request("/api/report-pdf", { method });

      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
      expect(kit.clientCreated).not.toHaveBeenCalled();
      expect(kit.render).not.toHaveBeenCalled();
    },
  );
});
