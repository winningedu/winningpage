// 성장설계 영업일 계산에 쓰는 회원 시간대(profiles.time_zone). 대체값 없이 없으면 던진다.

import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import { isValidTimeZone } from "../../../src/lib/time/zone.js";
import { must, mustHave } from "../db/must.js";
import { ProblemError } from "../hono/problem.js";
import type { Db } from "../types.js";

/** 개월 경계를 자를 때 쓰는 회원 시간대. 올바른 IANA 이름이 아니면 대체값 없이 409 로 막는다. */
export function requireMemberTimeZone(tz: unknown): string {
  if (!isValidTimeZone(tz)) {
    throw new ProblemError(
      409,
      "회원 시간대가 올바르지 않아 만료일을 계산할 수 없습니다.",
      PROBLEM_CODE.INVALID_TIME_ZONE,
    );
  }
  return tz;
}

export async function loadMemberTimeZone(
  db: Db,
  userId: string,
): Promise<string> {
  const row = must(
    await db
      .from("profiles")
      .select("time_zone")
      .eq("id", userId)
      .maybeSingle(),
    "profiles 조회 실패",
  );
  return mustHave(row, "profiles 행").time_zone;
}
