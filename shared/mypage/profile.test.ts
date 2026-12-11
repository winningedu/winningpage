// updateProfileBody 의 birth_date: 실존하는 YYYY-MM-DD 만 받고, 다른 칸과 함께 보내도 된다.

import { describe, expect, test } from "vitest";
import { updateProfileBody } from "#shared/mypage/profile.js";

describe("updateProfileBody.birth_date", () => {
  test("실존하는 YYYY-MM-DD 를 받는다", () => {
    expect(updateProfileBody.parse({ birth_date: "2010-03-04" })).toEqual({
      birth_date: "2010-03-04",
    });
  });

  test.each(["2010-02-30", "2010-3-4", "20100304", "2010-13-01", ""])(
    "실존하지 않거나 형식이 다른 값(%s)은 거절한다",
    (value) => {
      expect(updateProfileBody.safeParse({ birth_date: value }).success).toBe(
        false,
      );
    },
  );

  test("다른 칸과 함께 보낼 수 있다", () => {
    expect(
      updateProfileBody.safeParse({
        birth_date: "2010-03-04",
        school_name: "x",
      }).success,
    ).toBe(true);
  });
});
