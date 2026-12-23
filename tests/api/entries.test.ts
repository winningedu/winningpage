// 루트 api/ 의 Vercel 진입 함수. fetch 와 config(런타임, 시간 한도)를 본다. 본문은 apps/api 에 있다.

import { describe, expect, test } from "vitest";
import app, { config as appConfig } from "../../api/app.js";
import { config as appConfig30 } from "../../api/app-30.js";
import { config as appConfig60 } from "../../api/app-60.js";
import cron60, { config as cronConfig60 } from "../../api/cron-60.js";
import cron300, { config as cronConfig300 } from "../../api/cron-300.js";
import reportPdf, { config as reportPdfConfig } from "../../api/report-pdf.js";

const callReportPdf = (path: string, method: string) =>
  reportPdf.fetch(
    new Request(`https://winningpage.vercel.app${path}`, { method }),
  );

describe("진입 함수", () => {
  test("fetch 를 내보내고 한도는 진입 함수별로 정해져 있다", () => {
    expect(typeof app.fetch).toBe("function");
    expect(appConfig).toEqual({ runtime: "nodejs" });
    expect(appConfig30).toEqual({ runtime: "nodejs", maxDuration: 30 });
    expect(appConfig60).toEqual({ runtime: "nodejs", maxDuration: 60 });
  });

  test("크론 진입 함수는 300초와 60초 둘이다", () => {
    expect(typeof cron300.fetch).toBe("function");
    expect(typeof cron60.fetch).toBe("function");
    expect(cronConfig300).toEqual({ runtime: "nodejs", maxDuration: 300 });
    expect(cronConfig60).toEqual({ runtime: "nodejs", maxDuration: 60 });
  });
});

describe("api/report-pdf 진입 함수", () => {
  test("콘솔 학습진단 PDF 경로를 받는다(POST 만 허용)", async () => {
    const r = await callReportPdf("/api/console/coaching/report-pdf", "GET");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
  });

  test("기존 /api/report-pdf 도 그대로 받는다", async () => {
    const r = await callReportPdf("/api/report-pdf", "GET");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
  });

  test("Chromium 이 쓸 60초 한도를 둔다", () => {
    expect(reportPdfConfig).toEqual({ runtime: "nodejs", maxDuration: 60 });
  });
});
