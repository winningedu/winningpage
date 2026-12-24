// PDF 워터마크 주입: 열람자 이름, 로그인 아이디, 날짜가 모든 쪽에 반복해서 찍힌다.

import { describe, expect, test } from "vitest";
import { injectWatermark } from "#api/_lib/pdf/watermark.js";

const DOC =
  "<!DOCTYPE html><html><head></head><body><main>리포트</main></body></html>";
const VIEWER = { name: "박지훈", loginId: "teacher01", date: "2026-12-08" };

describe("injectWatermark", () => {
  test("이름, 로그인 아이디, 날짜를 본문 끝에 넣고 원래 본문은 그대로 둔다", () => {
    const out = injectWatermark(DOC, VIEWER);
    expect(out).toContain("<main>리포트</main>");
    expect(out).toMatch(/박지훈 teacher01 2026-12-08/);
    expect(out.indexOf("박지훈")).toBeGreaterThan(out.indexOf("</main>"));
    expect(out.indexOf("박지훈")).toBeLessThan(out.indexOf("</body>"));
  });

  test("모든 쪽에 반복되도록 쪽 크기를 채우는 fixed 겹침 칸으로 넣는다", () => {
    const out = injectWatermark(DOC, VIEWER);
    expect(out).toMatch(/position:\s*fixed/);
    expect(out).toMatch(/pointer-events:\s*none/);
    expect(out.match(/박지훈 teacher01 2026-12-08/g)?.length).toBeGreaterThan(
      1,
    );
  });

  test("넣는 글자는 모두 이스케이프한다", () => {
    const out = injectWatermark(DOC, {
      name: '<img src=x onerror="a()">',
      loginId: "a&b",
      date: "2026-12-08",
    });
    expect(out).not.toContain("<img src=x");
    expect(out).toContain("&lt;img src=x onerror=&quot;a()&quot;&gt;");
    expect(out).toContain("a&amp;b");
  });

  test("로그인 아이디가 없으면 이름과 날짜만 찍는다", () => {
    const out = injectWatermark(DOC, { ...VIEWER, loginId: null });
    expect(out).toContain("박지훈 2026-12-08");
  });

  test("본문 닫는 태그가 없으면 문서 끝에 붙인다", () => {
    const out = injectWatermark("<p>리포트</p>", VIEWER);
    expect(out.startsWith("<p>리포트</p>")).toBe(true);
    expect(out).toContain("박지훈");
  });
});
