import { describe, expect, test } from "vitest";
import { toHyphenated } from "#api/_lib/account/toHyphenated.js";

describe("toHyphenated", () => {
  test("11자리와 10자리에 하이픈을 넣는다", () => {
    expect(toHyphenated("01012345678")).toBe("010-1234-5678");
    expect(toHyphenated("0111234567")).toBe("011-123-4567");
  });
  test("그 밖의 길이는 그대로 돌려준다", () => {
    expect(toHyphenated("")).toBe("");
    expect(toHyphenated("123")).toBe("123");
  });
});
