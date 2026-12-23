// apps/api/report-pdf.ts 진입 함수: 학생과 학부모 PDF 경로와 교사 콘솔 학습진단 PDF 경로를 한 함수가 받는다.

import { describe, expect, test } from "vitest";
import entry, { config } from "../../api/report-pdf.js";

const call = (path: string, method: string) =>
  entry.fetch(new Request(`https://winningpage.vercel.app${path}`, { method }));

describe("api/report-pdf 진입 함수", () => {
  test("콘솔 학습진단 PDF 경로를 받는다(POST 만 허용)", async () => {
    const r = await call("/api/console/coaching/report-pdf", "GET");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
  });

  test("기존 /api/report-pdf 도 그대로 받는다", async () => {
    const r = await call("/api/report-pdf", "GET");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
  });

  test("Chromium 이 쓸 60초 한도를 둔다", () => {
    expect(config).toEqual({ runtime: "nodejs", maxDuration: 60 });
  });
});
