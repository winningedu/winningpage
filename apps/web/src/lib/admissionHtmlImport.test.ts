import { describe, expect, it, vi } from "vitest";
import { importCell } from "@/lib/admissionHtmlImport.js";
import * as parsing from "@/lib/admissionParsing.js";

vi.mock("@/lib/admissionParsing.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/admissionParsing.js")>();
  return {
    ...actual,
    importChangeDocFromHtml: vi.fn(actual.importChangeDocFromHtml),
  };
});

// catch 변수를 unknown으로 좁힌 뒤에도 사유 문구가 예전 `err.message`와 같아야 한다.
describe("importCell catch 사유 문구", () => {
  const row = { university_name: "테스트대", detail_status: null };

  it("Error를 던지면 message가 사유에 실린다", () => {
    vi.mocked(parsing.importChangeDocFromHtml).mockImplementationOnce(() => {
      throw new Error("boom");
    });
    const result = importCell("previous_year_changes", "<p>x</p>", row);
    expect(result).toMatchObject({
      classification: "needsReview",
      reason: expect.stringContaining("table: 예외 boom"),
    });
  });

  it("message 없는 값을 던지면 undefined 문구가 실린다", () => {
    vi.mocked(parsing.importChangeDocFromHtml).mockImplementationOnce(() => {
      throw "plain";
    });
    const result = importCell("previous_year_changes", "<p>x</p>", row);
    expect(result).toMatchObject({
      reason: expect.stringContaining("table: 예외 undefined"),
    });
  });
});
