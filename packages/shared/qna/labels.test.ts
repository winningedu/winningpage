import { describe, expect, test } from "vitest";
import {
  KIND_LABEL,
  ORG_TYPE_LABEL,
  STATUS_LABEL,
} from "#shared/qna/labels.js";
import {
  QNA_ANSWER_STATUSES,
  QNA_INTRO_STATUSES,
  QNA_KINDS,
  QNA_ORG_TYPES,
} from "#shared/qna/posts.js";

describe("온라인문의 표시 이름", () => {
  test("유형, 상태, 기관 유형 값마다 이름이 하나씩 있다", () => {
    expect(Object.keys(KIND_LABEL).sort()).toEqual([...QNA_KINDS].sort());
    expect(Object.keys(STATUS_LABEL).sort()).toEqual(
      [...QNA_INTRO_STATUSES, ...QNA_ANSWER_STATUSES].sort(),
    );
    expect(Object.keys(ORG_TYPE_LABEL).sort()).toEqual(
      [...QNA_ORG_TYPES].sort(),
    );
  });
});
