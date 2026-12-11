import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn(), delete: vi.fn() }));

vi.mock("@/lib/http/client", () => ({
  api: { post: mocks.post, delete: mocks.delete },
}));

import {
  EMPTY_MANUAL_FORM,
  type ManualForm,
  removeManualActivity,
  saveManualActivity,
  validateManualForm,
} from "@/components/growth/collect/manualActivity";

interface Parse {
  parse: (value: unknown) => unknown;
}

const ROW = "33333333-3333-4333-8333-333333333333";

const filled: ManualForm = {
  gradeLabel: "고1",
  semester: "2",
  subjectGroup: "통합사회",
  topic: "도시 열섬 현상",
  concept: "",
  method: "",
  result: "",
  limitation: "",
};

describe("직접 입력 폼 검증", () => {
  test("학년, 학기, 과목 또는 영역, 주제가 있으면 통과하고 빈 서술 칸은 null 로 둔다", () => {
    expect(validateManualForm(filled)).toEqual({
      ok: true,
      value: {
        gradeLabel: "고1",
        semester: 2,
        subjectGroup: "통합사회",
        topic: "도시 열섬 현상",
        concept: null,
        method: null,
        result: null,
        limitation: null,
      },
    });
  });

  test("비어 있는 필수 칸마다 오류를 모은다", () => {
    const result = validateManualForm(EMPTY_MANUAL_FORM);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual([
        "gradeLabel",
        "semester",
        "subjectGroup",
        "topic",
      ]);
    }
  });

  test("공백만 있는 칸은 비어 있는 것으로 본다", () => {
    const result = validateManualForm({ ...filled, topic: "   " });
    expect(result.ok).toBe(false);
  });

  test("값 앞뒤 공백은 잘라 낸다", () => {
    const result = validateManualForm({ ...filled, concept: "  열섬  " });
    expect(result.ok && result.value.concept).toBe("열섬");
  });

  test("너무 긴 글은 거절한다", () => {
    const result = validateManualForm({ ...filled, result: "가".repeat(1001) });
    expect(result.ok).toBe(false);
  });
});

describe("저장과 삭제", () => {
  beforeEach(() => {
    mocks.post.mockReset();
    mocks.delete.mockReset();
  });

  test("값을 그대로 서버 라우트에 보내고 id 를 돌려받는다", async () => {
    mocks.post.mockReturnValue({
      json: async (schema: Parse) => schema.parse({ id: ROW }),
    });
    const v = validateManualForm(filled);
    if (!v.ok) throw new Error("검증 실패");
    expect(await saveManualActivity(v.value)).toEqual({ id: ROW });
    expect(mocks.post).toHaveBeenCalledWith("growth/manual-activity", {
      json: v.value,
    });
  });

  test("삭제는 id 만 보낸다", async () => {
    mocks.delete.mockReturnValue({
      json: async (schema: Parse) => schema.parse({}),
    });
    expect(await removeManualActivity(ROW)).toEqual({});
    expect(mocks.delete).toHaveBeenCalledWith("growth/manual-activity", {
      json: { id: ROW },
    });
  });
});
