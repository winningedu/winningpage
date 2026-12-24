import { describe, expect, test } from "vitest";
import { pickGradeLabel } from "@/lib/growth/profile";

describe("pickGradeLabel", () => {
  test("알려진 학년 라벨만 돌려준다", () => {
    expect(pickGradeLabel({ grade: "고2" })).toBe("고2");
    expect(pickGradeLabel({ grade: "N수" })).toBe("N수");
  });

  test("프로필이 없거나 학년이 없거나 모르는 값이면 null 이다", () => {
    expect(pickGradeLabel(null)).toBeNull();
    expect(pickGradeLabel({})).toBeNull();
    expect(pickGradeLabel({ grade: "중3" })).toBeNull();
    expect(pickGradeLabel({ grade: 2 })).toBeNull();
  });
});
