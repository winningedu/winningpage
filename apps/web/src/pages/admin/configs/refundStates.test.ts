// 환불 신청 상태 모델(REV-02#3, #6), 현금 환급(REV-01-2#7, #8), 환불 처리 대장(REV-04) 스키마 회귀 테스트.
// 살아 있는 DB 없이 마이그레이션 원문을 읽는다(refundLedger.test.ts 와 같은 방식). 실제 실행 검증은 CI 재생 리허설 몫이다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../../..");
const MIGRATIONS = path.join(REPO_ROOT, "supabase/migrations");

const files = fs
  .readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort();
const sql = files
  .map((file) => fs.readFileSync(path.join(MIGRATIONS, file), "utf8"))
  .join("\n");

// 가장 나중 정의(CREATE 부터 다음 $$; 또는 ;\n 까지).
function lastFunction(name: string): string {
  const start = sql.lastIndexOf(
    `CREATE OR REPLACE FUNCTION "public"."${name}"(`,
  );
  return sql.slice(start, sql.indexOf("$;", start));
}
function lastView(name: string): string {
  const start = sql.lastIndexOf(`CREATE OR REPLACE VIEW "public"."${name}"`);
  return sql.slice(start, sql.indexOf(";\n", start));
}
function lastConstraint(name: string): string {
  const start = sql.lastIndexOf(`"${name}" CHECK`);
  return sql.slice(start, sql.indexOf("\n", start));
}

const OPEN = [
  "requested",
  "reviewing",
  "approved",
  "cash_pending",
  "processing",
];

describe("상태 값", () => {
  test("여섯 상태(접수, 검토중, 승인, 반려, 현금처리중, 환불완료)와 이전 처리중을 허용한다", () => {
    const check = lastConstraint("refund_requests_status_check");
    for (const status of [...OPEN, "rejected", "completed"]) {
      expect(check, status).toContain(`'${status}'`);
    }
  });

  test("학부모 승인 전에는 접수, 검토중, 반려까지만 간다", () => {
    const check = lastConstraint(
      "refund_requests_approval_before_processing_check",
    );
    expect(check).toContain("'requested'");
    expect(check).toContain("'reviewing'");
    expect(check).toContain("'rejected'");
    expect(check).not.toContain("'approved'::\"text\"])");
  });

  test("환불 방법에 현금 환급이 있다", () => {
    expect(lastConstraint("refund_requests_refund_method_check")).toContain(
      "'현금환급'",
    );
  });

  test("반려 사유는 반려 상태에만 있다", () => {
    expect(
      lastConstraint("refund_requests_reject_reason_status_check"),
    ).toMatch(/reject_reason.*IS NULL.*OR.*status.*= 'rejected'/);
  });

  test("현금처리중 건은 송금 증빙 없이 완료로 가지 못한다", () => {
    expect(lastConstraint("refund_requests_cash_proof_check")).toMatch(
      /refund_method.*'현금환급'.*status.*'completed'.*transfer_proof/,
    );
  });
});

describe("열린 신청", () => {
  test("주문 전체 열린 신청 유니크 인덱스가 새 열린 상태를 모두 덮는다", () => {
    const start = sql.lastIndexOf('INDEX "refund_requests_open_order_uniq"');
    const index = sql.slice(start, sql.indexOf(";", start));
    for (const status of OPEN) expect(index, status).toContain(`'${status}'`);
  });

  test("새 신청의 겹침 검사가 새 열린 상태를 모두 본다(두 번 환불 방지)", () => {
    const body = lastFunction("fn_request_refund");
    const clause = body.slice(body.indexOf("select r.* into v_overlap"));
    for (const status of OPEN) expect(clause, status).toContain(`'${status}'`);
  });
});

describe("관리자 상태 전이", () => {
  const body = lastFunction("fn_admin_transition_refund");

  test("관리자만 부르고 행을 잠근다", () => {
    expect(body).toContain("is_admin()");
    expect(body).toContain("42501");
    expect(body).toMatch(/for update/);
  });

  test("접수에서 검토중, 검토중에서 승인 또는 반려만 허용한다", () => {
    expect(body).toMatch(/'start_review'[\s\S]*'requested'[\s\S]*'reviewing'/);
    expect(body).toMatch(/'approve'[\s\S]*'reviewing'[\s\S]*'approved'/);
    expect(body).toMatch(/'reject'[\s\S]*'reviewing'[\s\S]*'rejected'/);
  });

  test("학부모 승인 전 건은 관리자 승인으로 넘기지 않는다", () => {
    expect(body).toContain("WC035");
  });

  test("반려 사유가 비면 '사유 미입력'으로 저장한다", () => {
    expect(body).toContain("'사유 미입력'");
  });

  test("허용되지 않은 전이는 거부한다", () => {
    expect(body).toContain("WC036");
  });
});

describe("현금 환급", () => {
  const start = lastFunction("fn_start_cash_refund");
  const finish = lastFunction("fn_complete_cash_refund");

  test("승인 건만 현금처리중으로 넘기고 방법과 시각을 남긴다", () => {
    expect(start).toContain("is_admin()");
    expect(start).toMatch(/for update/);
    expect(start).toMatch(/status not in \('approved', 'processing'\)/);
    expect(start).toContain("'cash_pending'");
    expect(start).toContain("refund_method");
    expect(start).toContain("'현금환급'");
    expect(start).toContain("cash_pending_at");
  });

  test("현금처리중으로 넘기기 전에 초과 환불과 재견적을 막는다", () => {
    expect(start).toContain("WC037");
    expect(start).toContain("WC039");
  });

  test("완료는 송금 증빙이 있어야 하고 완료 정본 함수를 거친다", () => {
    expect(finish).toContain("WC130");
    expect(finish).toContain("transfer_proof");
    expect(finish).toMatch(/status <> 'cash_pending'/);
    expect(finish).toContain("public.fn_complete_refund(");
  });
});

describe("완료 정본 fn_complete_refund", () => {
  const body = lastFunction("fn_complete_refund");

  test("승인, 이전 처리중, 현금처리중만 완료한다(접수와 검토중은 막는다)", () => {
    expect(body).toMatch(
      /v_row\.status not in \('approved', 'processing', 'cash_pending'\)/,
    );
  });

  test("이미 완료된 건을 다시 완료하지 않는다(WC036)", () => {
    expect(body).toContain("WC036");
  });

  test("현금처리중 건은 송금 증빙이 있어야 완료한다", () => {
    expect(body).toMatch(/cash_pending[\s\S]*transfer_proof[\s\S]*WC130/);
  });

  test("가드와 회수, 주문 종결, 기록이 그대로다", () => {
    for (const code of ["42501", "WC026", "WC010", "WC035", "WC037", "WC039"]) {
      expect(body, code).toContain(code);
    }
    expect(body).toContain("fn_revoke_program_access_for_order");
    expect(body).toMatch(
      /completed_at\s*=\s*coalesce\(completed_at, now\(\)\)/,
    );
    expect(body).toMatch(
      /processed_by\s*=\s*coalesce\(processed_by, auth\.uid\(\)\)/,
    );
    expect(body).toMatch(
      /refund_method\s*=\s*coalesce\(refund_method, v_method\)/,
    );
    expect(body).toContain("set_config('winning.refund_completing'");
  });
});

describe("환불 처리 대장 뷰", () => {
  const view = lastView("admin_refund_ledger");

  test("완료 건과 현금처리중 건을 함께 싣는다", () => {
    expect(view).toContain(`WITH ("security_invoker"='on')`);
    expect(view).toMatch(/'completed'::"text"/);
    expect(view).toMatch(/'cash_pending'::"text"/);
  });

  test("처리일, 결제사 거래번호, 송금 증빙을 싣는다", () => {
    // 현금 환급은 현금처리중으로 올린 시각이 처리일이고 완료해도 바뀌지 않는다(REV-04#2).
    expect(view).toMatch(
      /COALESCE\("r"\."cash_pending_at", "r"\."completed_at"\) AS "processed_at"/,
    );
    expect(view).toContain('AS "transaction_key"');
    expect(view).toContain('"r"."transfer_proof"');
  });

  test("사유에 온라인 신청 연계 꼬리표를 붙인다(REV-04#3)", () => {
    expect(view).toMatch(
      /concat_ws\(' ', "r"\."reason", \('\(온라인 신청 #' \|\| "r"\."id" \|\| ' 연계\)'\)\) AS "reason_label"/,
    );
  });
});

describe("권한", () => {
  test("새 함수는 authenticated 에만 실행을 준다", () => {
    for (const fn of [
      "fn_admin_transition_refund",
      "fn_start_cash_refund",
      "fn_complete_cash_refund",
    ]) {
      expect(sql).toMatch(
        new RegExp(
          `GRANT EXECUTE ON FUNCTION "public"."${fn}"\\([^)]*\\) TO "authenticated";`,
          "i",
        ),
      );
      expect(sql).not.toMatch(
        new RegExp(`ON FUNCTION "public"."${fn}"\\([^)]*\\) TO "anon"`, "i"),
      );
    }
  });
});
