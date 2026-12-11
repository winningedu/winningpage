import { describe, expect, test } from "vitest";
import { createQnaFake } from "#api/_lib/qna/route.testkit.js";
import { readQnaBoardEnabled } from "#api/_lib/qna/switch.js";

const fake = (data: unknown, error?: unknown) =>
  createQnaFake({ tables: { app_settings: () => ({ data, error }) } });

describe("게시판 스위치", () => {
  test("app_settings 의 qna_board_enabled 가 boolean true 일 때만 열린다", async () => {
    const f = fake({ value: true });
    expect(await readQnaBoardEnabled(f.client as never)).toBe(true);
    const query = f.recorder.queries[0];
    expect(query?.calls).toContainEqual({
      method: "eq",
      args: ["key", "qna_board_enabled"],
    });
  });

  test.each([
    ["행이 없음", null],
    ["false", { value: false }],
    ["문자열 true", { value: "true" }],
    ["숫자 1", { value: 1 }],
    ["null", { value: null }],
  ])("%s 이면 닫힌 것으로 본다", async (_name, data) => {
    expect(await readQnaBoardEnabled(fake(data).client as never)).toBe(false);
  });

  test("읽기 오류는 코드만 담은 오류로 던진다", async () => {
    const f = fake(null, { code: "XX000", details: "비밀 본문" });
    await expect(readQnaBoardEnabled(f.client as never)).rejects.toThrow(
      "qna db XX000",
    );
  });
});
