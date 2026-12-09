// 처리 중 수동처리 실패로 닫기(fn_manual_refund_fail_after_lookup) 보냄 표시 규칙 회귀 테스트(REV-01#17, 소유자 결정 2026-12-09).
// DB 없이 문장 단위로 본다(로컬 스택은 공유라 마이그레이션을 적용하지 않는다).

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../supabase/migrations",
);

function migration(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

function functionBody(sql: string, name: string): string {
  const start = sql.search(
    new RegExp(`create or replace function public\\.${name}\\(`, "i"),
  );
  if (start < 0) return "";
  return sql.slice(start, sql.indexOf("$;", sql.indexOf("$", start) + 2) + 3);
}

function quotedList(text: string): string[] {
  return [...text.matchAll(/['"]([^'"]+)['"]/g)].flatMap(
    (match) => match[1] ?? [],
  );
}

function numberList(text: string): number[] {
  return [...text.matchAll(/\d+/g)].map((match) => Number(match[0]));
}

// 같은 함수를 다시 정의한 가장 늦은 마이그레이션이 지금 정의다.
const sql =
  fs
    .readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => fs.readFileSync(path.join(MIGRATIONS, name), "utf8"))
    .filter((text) =>
      /create or replace function public\.fn_manual_refund_fail_after_lookup\(/i.test(
        text,
      ),
    )
    .at(-1) ?? "";
const body = functionBody(sql, "fn_manual_refund_fail_after_lookup");
const manualCard = fs.readFileSync(
  path.resolve(import.meta.dirname, "manualCard.ts"),
  "utf8",
);

describe("fn_manual_refund_fail_after_lookup 보냄 표시", () => {
  test("직전 정의와 같은 시그니처와 권한 확인, 행 잠금, 이미 실패한 줄 그대로 반환을 지킨다", () => {
    expect(body).toMatch(
      /fn_manual_refund_fail_after_lookup\(p_window_key text\) returns public\.manual_refunds/,
    );
    expect(body).toMatch(
      /if not public\.fn_admin_can\('refundRequests', 'edit'\) then\s+raise exception 'not_authorized' using errcode = '42501';/,
    );
    expect(body).toContain(
      "pg_advisory_xact_lock(hashtextextended(v_order_id, 100))",
    );
    expect(body).toMatch(/v_row\.status = 'failed' then\s+return v_row;/);
    expect(body).toContain("set status = 'failed'");
    expect(sql).not.toMatch(/^\s*(grant|revoke)\b/im);
  });

  test("보낸 적이 없으면(last_toss_reply 가 null) 닫는다", () => {
    expect(body).toMatch(/v_row\.last_toss_reply is not null/);
  });

  test("보냄 표시만 있으면(status 가 null) 닫지 않고 WC158", () => {
    expect(body).toMatch(
      /jsonb_typeof\(v_row\.last_toss_reply -> 'status'\) = 'number'/,
    );
    expect(body).toContain("errcode = 'WC158'");
    expect(body).toContain(
      "결제사가 아직 처리 중입니다. 잠시 뒤 다시 확인해 주세요.",
    );
  });

  test("status 가 null 이면 비교가 NULL 이 되어 건너뛰지 않도록 null 을 먼저 막는다", () => {
    expect(body).toMatch(
      /if v_status is null or not \(v_status between 400 and 499/,
    );
  });

  test("확정된 4xx(400부터 499)만 닫을 수 있고 5xx 는 닫지 않는다", () => {
    expect(body).toMatch(/v_status between 400 and 499/);
  });

  test("다시 시도할 4xx 와 처리 중 코드는 닫지 않는다", () => {
    expect(body).toMatch(/v_status not in \(([\d, ]+)\)/);
    expect(body).toMatch(
      /coalesce\(v_reply_code, ''\) not in \('IDEMPOTENT_REQUEST_PROCESSING', 'ALREADY_PROCESSING_REQUEST', 'ALREADY_REFUNDING_PAYMENT', 'PROVIDER_ERROR'\)/,
    );
  });

  test("SQL 의 다시 시도할 상태와 처리 중 코드는 manualCard.ts 의 집합과 같다", () => {
    const tsStatus = manualCard.match(
      /RETRYABLE_CLIENT_STATUS = new Set\(\[([^\]]*)\]\)/,
    );
    const tsCodes = manualCard.match(
      /IN_PROGRESS_TOSS_CODES = new Set\(\[([^\]]*)\]\)/,
    );
    const sqlStatus = body.match(/v_status not in \(([^)]*)\)/);
    const sqlCodes = body.match(
      /coalesce\(v_reply_code, ''\) not in \(([^)]*)\)/,
    );
    expect(tsStatus && tsCodes && sqlStatus && sqlCodes).toBeTruthy();
    expect(numberList(sqlStatus?.[1] ?? "").sort()).toEqual(
      numberList(tsStatus?.[1] ?? "").sort(),
    );
    expect(quotedList(sqlCodes?.[1] ?? "").sort()).toEqual(
      quotedList(tsCodes?.[1] ?? "").sort(),
    );
  });

  test("데이터 문장이 없다", () => {
    expect(sql).not.toMatch(/^\s*(insert|delete)\b/im);
  });
});
