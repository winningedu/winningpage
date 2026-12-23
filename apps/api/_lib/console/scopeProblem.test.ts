// Hono 콘솔 라우트가 쓰는 던지는 도우미. 범위 밖 대상, 교사 관리의 예상된 실패를 ProblemError 로 바꾼다(res 를 받는 옛 도우미와 같은 상태, 코드, 문구).

import { describe, expect, test } from "vitest";
import { assertInScope } from "#api/_lib/console/scope.js";
import { RpcError } from "#api/_lib/console/teacherAccounts.js";
import {
  AuthSyncError,
  teacherProblem,
} from "#api/_lib/console/teacherManage.js";
import type { ConsoleActor } from "#api/_lib/console/types.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

const homeroom: ConsoleActor = {
  kind: "homeroom",
  tenantId: "tenant-1",
  teacherId: "teacher-1",
  classIds: ["class-1"],
  proxySessionId: null,
  mustChangePassword: false,
  loginId: "T1",
  readOnly: false,
};

describe("assertInScope", () => {
  test("범위 안이면 던지지 않는다", () => {
    expect(() =>
      assertInScope(homeroom, { tenantId: "tenant-1", classId: "class-1" }),
    ).not.toThrow();
  });

  test("다른 기관이나 담당 밖 학급이면 404 NOT_FOUND 를 던진다", () => {
    for (const target of [
      { tenantId: "tenant-2", classId: "class-1" },
      { tenantId: "tenant-1", classId: "class-9" },
    ]) {
      let thrown: unknown;
      try {
        assertInScope(homeroom, target);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(ProblemError);
      expect(thrown).toMatchObject({
        status: 404,
        code: "NOT_FOUND",
        message: "대상을 찾을 수 없습니다.",
      });
    }
  });
});

describe("teacherProblem", () => {
  test("Auth 동기화 실패는 502 AUTH_SYNC_FAILED 다", () => {
    expect(teacherProblem(new AuthSyncError("ban"))).toMatchObject({
      status: 502,
      code: "AUTH_SYNC_FAILED",
      message:
        "변경은 저장됐지만 로그인 계정 반영을 마치지 못했습니다. 같은 요청을 다시 보내 주세요.",
    });
  });

  test("알려진 DB 규칙 위반은 그 코드의 응답이다", () => {
    expect(teacherProblem(new RpcError("x", "23505"))).toMatchObject({
      status: 409,
      code: "CLASS_TAKEN",
    });
  });

  test("그 밖의 에러는 undefined 다", () => {
    expect(teacherProblem(new Error("boom"))).toBeUndefined();
    expect(teacherProblem(new RpcError("x", "XX000"))).toBeUndefined();
  });
});
