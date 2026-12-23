// toStepError: 서버 problem 응답을 폼이 reason, detail, field 로 읽는 결과로 바꾼다. 응답이 없던 실패는 그대로 돌려준다.

import { describe, expect, it } from "vitest";
import {
  SubmitStepError,
  toStepError,
} from "@/components/mentorApply/submitErrors";
import { ApiError } from "@/lib/http/client";

const problemError = (extra: Record<string, unknown>) =>
  new ApiError({
    status: 429,
    code: "submit_cooldown",
    detail: "잠시 후 다시 시도해 주세요.",
    problem: {
      type: "about:blank",
      title: "Too Many Requests",
      status: 429,
      detail: "잠시 후 다시 시도해 주세요.",
      code: "submit_cooldown",
      ...extra,
    },
  });

describe("toStepError", () => {
  it("problem 의 code 는 reason, detail 은 detail, 확장 멤버는 field 와 retry_after 로 읽는다", () => {
    const result = toStepError(
      "submit",
      problemError({ field: "phone", retry_after: 42 }),
    );

    expect(result).toBeInstanceOf(SubmitStepError);
    expect(result).toMatchObject({
      stage: "submit",
      result: {
        reason: "submit_cooldown",
        detail: "잠시 후 다시 시도해 주세요.",
        field: "phone",
        retry_after: 42,
      },
    });
  });

  it("확장 멤버가 없으면 field 와 retry_after 도 없다", () => {
    const result = toStepError("upload", problemError({}));

    expect(result).toBeInstanceOf(SubmitStepError);
    const step = result as SubmitStepError;
    expect(step.stage).toBe("upload");
    expect(step.result).toEqual({
      reason: "submit_cooldown",
      detail: "잠시 후 다시 시도해 주세요.",
    });
  });

  it("problem 이 아닌 응답은 reason 과 detail 없이 단계만 알린다", () => {
    const result = toStepError(
      "submit",
      new ApiError({
        status: 502,
        code: "HTTP_502",
        detail: "요청을 처리하지 못했어요.",
      }),
    );

    expect(result).toBeInstanceOf(SubmitStepError);
    expect((result as SubmitStepError).result).toBeNull();
  });

  it("응답이 없던 실패(네트워크)와 ApiError 가 아닌 오류는 그대로 돌려준다", () => {
    const network = new ApiError({
      status: null,
      code: "NETWORK",
      detail: "네트워크에 연결하지 못했어요.",
    });
    const other = new Error("boom");

    expect(toStepError("submit", network)).toBe(network);
    expect(toStepError("submit", other)).toBe(other);
  });
});
