// 학적 저장의 번호 중복 문구. 서버 problem 의 occupant 확장을 읽고, 없으면 서버 문구, 서버 응답이 없으면 저장 실패 문구다.

import { describe, expect, test } from "vitest";
import { ApiError } from "@/lib/http/client";
import { numberTakenMessage } from "@/pages/console/enrollmentEdit";
import { SAVE_FAILED_MESSAGE } from "@/pages/console/passwordRule";

const gradeLabel = (grade: string | null) => grade ?? "다학년";

const takenError = (extra: Record<string, unknown>) =>
  new ApiError({
    status: 409,
    code: "NUMBER_TAKEN",
    detail: "이미 사용 중인 번호입니다.",
    problem: {
      ...extra,
      type: "about:blank",
      title: "Conflict",
      status: 409,
      detail: "이미 사용 중인 번호입니다.",
      code: "NUMBER_TAKEN",
    },
  });

describe("numberTakenMessage", () => {
  test("occupant 가 있으면 자리와 이름을 넣은 문구다", () => {
    const error = takenError({
      occupant: {
        grade: "고2",
        className: "3",
        number: 7,
        displayName: "김*수",
      },
    });
    expect(numberTakenMessage(error, gradeLabel)).toBe(
      "이미 사용 중인 번호예요(고2 3반 7번, 김*수). 다른 번호를 골라 주세요",
    );
  });

  test("occupant 가 없으면 서버 문구다", () => {
    expect(numberTakenMessage(takenError({}), gradeLabel)).toBe(
      "이미 사용 중인 번호입니다.",
    );
  });

  test("서버 problem 이 없으면 저장 실패 문구다", () => {
    const error = new ApiError({
      status: null,
      code: "NETWORK",
      detail: "네트워크에 연결하지 못했어요.",
    });
    expect(numberTakenMessage(error, gradeLabel)).toBe(SAVE_FAILED_MESSAGE);
  });
});
