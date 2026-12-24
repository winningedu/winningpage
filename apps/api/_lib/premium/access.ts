// 프리미엄 회원 판정. 이용 기간은 DB 함수 fn_premium_in_period 하나가 정하고 앱에서 날짜를 다시 계산하지 않는다.
// 읽기에 실패하면 던진다(5xx, 통과시키지 않는다).

import type { PremiumAccess } from "@winning/shared/premium/access.js";
import { mustRead } from "#api/_lib/db/must.js";
import type { Db } from "#api/_lib/types.js";

interface Profile {
  member_type: string | null;
  tenant_id: string | null;
}

interface Designation {
  student_id: string;
  tenant_id: string;
  start_date: string;
  time_zone: string;
}

const COLUMNS = "student_id, tenant_id, start_date, time_zone";

const verdict = (
  status: PremiumAccess["status"],
  rest: Partial<PremiumAccess> = {},
): PremiumAccess => ({
  status,
  startDate: null,
  canRequestConsult: false,
  ...rest,
});

async function judgeStudent(
  db: Db,
  designation: Designation,
): Promise<PremiumAccess> {
  const inPeriod = await mustRead<boolean>(
    db.rpc("fn_premium_in_period", { p_student: designation.student_id }),
    "fn_premium_in_period",
  );
  if (inPeriod === true) return verdict("member");
  // 기간 밖이면 안내 화면을 고르려고 지정 시간대의 오늘을 DB 에 묻는다.
  const today = await mustRead<string>(
    db.rpc("fn_local_date", {
      p_ts: new Date().toISOString(),
      p_tz: designation.time_zone,
    }),
    "fn_local_date",
  );
  return today < designation.start_date
    ? verdict("not_started", { startDate: designation.start_date })
    : verdict("ended", { canRequestConsult: true });
}

export async function readPremiumAccess(
  db: Db,
  userId: string,
): Promise<PremiumAccess> {
  const [profile, designation] = await Promise.all([
    mustRead<Profile | null>(
      db
        .from("profiles")
        .select("member_type, tenant_id")
        .eq("id", userId)
        .maybeSingle(),
      "premium profile",
    ),
    mustRead<Designation | null>(
      db
        .from("premium_designations")
        .select(COLUMNS)
        .eq("student_id", userId)
        .is("released_at", null)
        .maybeSingle(),
      "premium designation",
    ),
  ]);
  // 지금 소속이 지정의 기관이 아니면 회원이 아니다(COM-002).
  if (!designation || profile?.tenant_id !== designation.tenant_id) {
    return verdict("not_member");
  }
  return judgeStudent(db, designation);
}
