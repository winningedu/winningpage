// 환불 처리 기록·대장 회귀 테스트 (QA 273·275).
//
// 이 묶음의 위험은 두 가지다.
//
//   1. fn_complete_refund 는 환불 정합성의 심장이다. 이번 요구는 "기록을 더하라"
//      뿐인데, 함수를 통째로 다시 쓰면서 가드 하나를 흘리면 **금액을 초과 환불하거나
//      승인 없이 환불이 나간다.** 그런 사고는 테스트가 없으면 사고가 난 뒤에 안다.
//      그래서 원문 가드가 전부 살아 있는지를 문자열로 잠근다.
//
//   2. 대장은 감사 기록이다. 손으로 고칠 수 있으면 증거가 되지 못한다.

import fs from "node:fs";
import path from "node:path";
import { expect, test, vi } from "vitest";

const zone = vi.hoisted(() => ({ current: "Asia/Seoul" }));
vi.mock("@winning/core/time/zone.js", () => ({
  browserTimeZone: () => zone.current,
}));

import { revenueConfigs } from "@/pages/admin/configs/revenue";
import { formatValue } from "@/pages/admin/shared/csvExport";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../../..");
const MIGRATIONS = path.join(REPO_ROOT, "supabase/migrations");

// 마이그레이션 전체를 이름 순으로 이은 현재 스키마 원본(squash 후에는 baseline 하나다).
const sql = fs
  .readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => fs.readFileSync(path.join(MIGRATIONS, file), "utf8"))
  .join("\n");

// 대장 뷰의 가장 나중 정의 본문(CREATE 부터 첫 줄끝 세미콜론까지).
const viewStart = sql.lastIndexOf(
  'CREATE OR REPLACE VIEW "public"."admin_refund_ledger"',
);
const viewBody = sql.slice(viewStart, sql.indexOf(";\n", viewStart));

type LedgerConfig = {
  table: string;
  order?: string;
  searchKeys?: string[];
  hideRowEdit?: boolean;
  readOnly?: boolean;
  noCreate?: boolean;
  excel?: boolean;
  sensitiveDownload?: boolean;
  columns: {
    key: string;
    label: string;
    options?: { value: string; label: string }[];
  }[];
  fields?: { key: string; readOnly?: boolean }[];
};

const ledger = revenueConfigs.refundLedger as unknown as LedgerConfig;
const requests = revenueConfigs.refundRequests as unknown as LedgerConfig;

// fn_complete_refund 원문이 지키던 가드들. 하나라도 빠지면 환불이 새거나
// 승인 절차가 무력화된다.
const REQUIRED_GUARDS = [
  "42501", // 어드민 아님
  "WC026", // 신청 없음
  "WC010", // 주문 없음
  "WC035", // 승인 전 완료 시도
  "WC036", // 처리 불가 상태
  "WC037", // 결제금액 초과 환불
  "WC039", // 신청 후 재견적이 줄었다
];

test.each(REQUIRED_GUARDS)(
  "fn_complete_refund 의 가드 %s 가 살아 있다",
  (code) => {
    expect(sql).toContain(code);
  },
);

test("권한 회수와 주문 종결도 그대로다", () => {
  // 환불했는데 이용권이 남아 있거나 주문이 paid 로 남으면 매출이 어긋난다.
  expect(sql).toContain("fn_revoke_program_access_for_order");
  expect(sql).toMatch(
    /update public\.orders[\s\S]*?set status\s*=\s*'refunded'/,
  );
});

test("완료 기록 세 가지를 찍는다", () => {
  expect(sql).toMatch(/completed_at\s*=\s*coalesce\(completed_at, now\(\)\)/);
  expect(sql).toMatch(
    /processed_by\s*=\s*coalesce\(processed_by, auth\.uid\(\)\)/,
  );
  expect(sql).toMatch(/refund_method\s*=\s*coalesce\(refund_method,/);
});

test("이미 찍힌 기록은 덮지 않는다", () => {
  // 최초 완료 시점이 정본이다. 재실행이 값을 밀어 쓰면 대장의 처리일이 바뀐다.
  for (const column of ["completed_at", "processed_by", "refund_method"]) {
    expect(sql, `${column} 이 coalesce 없이 덮어쓴다`).toMatch(
      new RegExp(`${column}\\s*=\\s*coalesce\\(${column},`),
    );
  }
});

test("환불방법은 완료 시점에 확정해 박는다 (뷰에서 유추하지 않는다)", () => {
  // 계좌 정보는 나중에 바뀔 수 있다. 유추하면 과거 대장이 조용히 달라진다.
  expect(sql).toContain("'계좌이체'");
  expect(sql).toContain("'카드취소'");
  // 뷰는 이미 박힌 컬럼을 그대로 내보내야 한다 — case 문이 있으면 유추다.
  expect(viewBody).toContain('"r"."refund_method"');
  expect(viewBody).not.toMatch(/case[\s\S]*계좌이체/);
});

test("기존 완료 건을 소급해서 채우지 않는다", () => {
  // updated_at·created_at 으로 메우면 그럴듯한 거짓 날짜가 대장에 박힌다.
  expect(sql).not.toMatch(
    /update public\.refund_requests[\s\S]{0,200}completed_at\s*=\s*(updated_at|created_at)/,
  );
});

test("대장 뷰는 완료 건과 현금처리중 건만 싣고 security_invoker 다", () => {
  // REV-04#1: 완료 건과 진행 중(현금처리중) 건을 함께 모은다.
  expect(viewBody).toContain(`WITH ("security_invoker"='on')`);
  expect(viewBody).toMatch(
    /WHERE \(\("r"\."status" = ANY \(ARRAY\['completed'::"text", 'cash_pending'::"text"\]\)\)/,
  );
  // 테스트 결제 격리: 보류된 테스트 주문의 환불은 대장에서 뺀다.
  expect(viewBody).toContain(
    'NOT "public"."fn_test_payment_held"("o"."is_test_payment")',
  );
});

test("QA 273 — 환불 신청 내역에 신청일과 처리일이 함께 있다", () => {
  const keys = requests.columns.map((column) => column.key);
  expect(keys).toContain("created_at");
  expect(keys).toContain("completed_at");
});

test("REV-02#2.1, REV-02#1.19: 환불 신청 목록은 파일23 칸에 환불 처리 대장의 항목을 더해 보인다", () => {
  // 번호 칸과 관리 칸은 범용 표가 그린다. 환불 처리일은 QA 행 272다.
  expect(requests.columns.map((column) => [column.key, column.label])).toEqual([
    ["order_id", "주문번호"],
    ["student_name", "수강자명"],
    ["order_name", "프로그램"],
    ["tenant_name", "소속코드"],
    ["paid_amount", "납부금액"],
    ["amount", "환불신청금액"],
    ["refund_method", "환불방법"],
    ["processed_by_name", "처리자"],
    ["reason", "신청사유"],
    ["created_at", "신청일시"],
    ["completed_at", "환불 처리일"],
    ["status", "상태"],
  ]);
});

test("REV-02#2.3: 목록 칸에 환불 신청자가 없다", () => {
  expect(requests.columns.map((column) => column.label)).not.toContain(
    "환불 신청자",
  );
});

test("REV-02#4.1: 검색창 하나로 주문번호, 수강자명, 프로그램을 찾는다", () => {
  expect(requests.searchKeys).toEqual([
    "order_id",
    "student_name",
    "order_name",
  ]);
});

test("REV-04#2: 대장 칸이 번호부터 상태까지 차례로 있다", () => {
  // 관리 칸은 줄 버튼(RefundRowActions)이 그린다. 소속코드 칸의 값 형식(REV-Q76)은 정하는 중이라 지금처럼 소속명을 보인다.
  expect(ledger.columns.map((column) => column.label)).toEqual([
    "번호",
    "처리일",
    "수강자명",
    "프로그램",
    "소속코드",
    "납부금액",
    "환불금액",
    "환불방법",
    "처리자",
    "사유",
    "상태",
  ]);
  expect(ledger.columns.map((column) => column.key)).toEqual([
    "id",
    "processed_at",
    "student_name",
    "program_name",
    "tenant_name",
    "paid_amount",
    "refund_amount",
    "refund_method",
    "processed_by_name",
    "reason_label",
    "status",
  ]);
});

test("REV-04#5, REV-04#8.3: 대장 상태 라벨은 처리완료, 현금처리중, 정정이다", () => {
  const status = ledger.columns.find((column) => column.key === "status");
  expect(status?.options).toEqual([
    { value: "completed", label: "처리완료" },
    { value: "cash_pending", label: "현금처리중" },
    { value: "corrected", label: "정정" },
  ]);
});

// 정정 함수의 가장 나중 정의 본문(CREATE 부터 첫 $; 까지).
const correctionStart = sql.lastIndexOf(
  "create or replace function public.fn_correct_refund_ledger_line(",
);
const correctionFn =
  correctionStart < 0
    ? ""
    : sql.slice(correctionStart, sql.indexOf("$;", correctionStart));

test("REV-04#8.3: 현금처리중 줄 하나에 음수 정정 줄 하나만 더할 수 있고 신청은 승인으로 돌아간다", () => {
  expect(correctionFn).not.toBe("");
  // 행을 잠근 뒤 현금처리중인지 보고, 아니면(처리완료, 이미 정정) WC036 으로 막는다. 정정 줄은 한 번에 하나다.
  expect(correctionFn).toMatch(/for update/);
  expect(correctionFn).toMatch(/status\s*(<>|!=)\s*'cash_pending'/);
  expect(correctionFn).toContain("WC036");
  expect(correctionFn).toMatch(/insert into public\.refund_ledger_corrections/);
  // 신청에서 온 줄이면 그 신청은 승인으로 돌아가 다시 환불처리할 수 있다.
  expect(correctionFn).toMatch(
    /update public\.refund_requests[\s\S]*?set status\s*=\s*'approved'/,
  );
  // 정정한 줄은 완료 처리 대상이 아니다: 수동처리 줄은 현금처리중이 아닌 정정 상태로 옮긴다.
  expect(correctionFn).toMatch(
    /update public\.manual_refunds[\s\S]*?set status\s*=\s*'corrected'/,
  );
});

test("REV-04#8.3: 대장 뷰가 원래 줄(정정)과 음수 정정 줄을 함께 싣는다", () => {
  expect(viewBody).toContain('"public"."refund_ledger_corrections"');
  expect(viewBody).toMatch(/'corrected'::"text" AS "status"/);
  expect(viewBody).toMatch(/-\s*"c"\."amount" AS "refund_amount"/);
  // 원래 줄은 올라간 날과 금액을 그대로 둔다.
  expect(viewBody).toContain('"c"."original_processed_at" AS "processed_at"');
});

test("REV-04#8.3: 정정 줄 표는 서버 함수만 쓰고 관리자는 읽기만 한다", () => {
  expect(sql).toMatch(
    /create table public\.refund_ledger_corrections[\s\S]*?\);/,
  );
  expect(sql).toMatch(
    /grant select on table public\.refund_ledger_corrections to authenticated/,
  );
  expect(sql).not.toMatch(
    /grant (insert|update|delete|all)[^;]*on table public\.refund_ledger_corrections to authenticated/,
  );
});

test("REV-04#8.4: 환불처리 권한이 있는 관리자만, 사유를 꼭 받고, 처리한 사람과 시각을 남긴다", () => {
  expect(correctionFn).toContain("fn_admin_can('refundRequests', 'edit')");
  expect(correctionFn).toContain("errcode = '42501'");
  expect(correctionFn).toMatch(
    /btrim\(coalesce\(p_reason[\s\S]*?errcode = '22023'/,
  );
  const ddlStart = sql.indexOf("create table public.refund_ledger_corrections");
  const ddl = sql.slice(ddlStart, sql.indexOf(");", ddlStart));
  expect(ddl).toMatch(/reason text not null check/);
  expect(ddl).toMatch(/corrected_by uuid/);
  expect(ddl).toMatch(
    /created_at timestamp with time zone not null default now\(\)/,
  );
});

test("REV-04#4: 처리일 늦은 순이고 수강자명과 프로그램으로 찾는다", () => {
  expect(ledger.order).toBe("processed_at");
  expect(ledger.searchKeys).toEqual(["student_name", "program_name"]);
});

test("REV-04#6: 상세는 줄 버튼의 상세 정보 창이 맡아 범용 폼 진입점을 끈다", () => {
  expect(ledger.hideRowEdit).toBe(true);
});

test("REV-02#3: 환불 신청 목록은 여섯 상태 라벨을 쓰고 승인 여부 칸이 없다", () => {
  const keys = requests.columns.map((column) => column.key);
  expect(keys).not.toContain("approval_status");
  const status = requests.columns.find((column) => column.key === "status");
  expect(status?.options?.map((option) => option.label)).toEqual([
    "접수",
    "검토중",
    "승인",
    "반려",
    "현금처리중",
    "환불완료",
    "처리중",
  ]);
});

test("REV-02-1#2, REV-02#5: 환불 신청에는 구 수정 양식, 줄 수정, 등록, 삭제가 없다", () => {
  // 메모는 상세 모달에서, 상태는 처리 버튼으로만 바꾼다. readOnly 가 범용 표의 삭제 버튼을 끄고 고객 신청 기록을 지우지 않는다.
  expect(requests.fields).toBeUndefined();
  expect(requests.readOnly).toBe(true);
  expect(requests.noCreate).toBe(true);
  expect(requests.hideRowEdit).toBe(true);
});

test("대장은 읽기 전용이고 상세 필드도 편집 불가다", () => {
  // 완료 처리는 fn_complete_refund 전용이다(WC038 트리거가 제네릭 PATCH 를 막는다).
  // 대장을 손으로 고칠 수 있으면 감사 기록이 되지 못한다.
  expect(ledger.table).toBe("admin_refund_ledger");
  expect(ledger.readOnly).toBe(true);
  expect(ledger.noCreate).toBe(true);
  for (const field of ledger.fields ?? []) {
    expect(field.readOnly, `${field.key} 가 편집 가능하다`).toBe(true);
  }
});

test("대장 다운로드는 개인정보 게이트를 탄다", () => {
  // 수강자명·소속명이 파일로 나간다.
  expect(ledger.excel).toBe(true);
  expect(ledger.sensitiveDownload).toBe(true);
});

test("REV-02#8: 환불 신청 내역 다운로드도 대장과 같은 게이트를 탄다", () => {
  // 신청자, 사유, 환불 계좌번호가 파일로 나간다. 규칙은 REV-01#18과 같다.
  expect(requests.excel).toBe(true);
  expect(requests.sensitiveDownload).toBe(true);
});

// REV-04#2.3: 처리일 칸은 대장에 올라간 시각의 날짜를 보는 관리자의 시간대로 보인다.
// 올라간 시각은 현금처리중으로 올린 때가 먼저라 완료 처리해도 바뀌지 않는다.
test("REV-04#2.3: 처리일은 올라간 시각을 보는 관리자 시간대의 날짜로 보인다", () => {
  const column = ledger.columns.find((c) => c.key === "processed_at") as {
    type?: string;
  };
  // 2026-12-01T16:00:00Z 는 서울에서 12월 2일 01:00, 로스앤젤레스에서 12월 1일 08:00 이다.
  zone.current = "Asia/Seoul";
  expect(formatValue("2026-12-01T16:00:00Z", column.type)).toBe("2026-12-02");
  zone.current = "America/Los_Angeles";
  expect(formatValue("2026-12-01T16:00:00Z", column.type)).toBe("2026-12-01");
});

test("REV-04#2.3: 처리일은 현금처리중으로 올린 시각을 먼저 쓰고 완료 처리가 덮지 않는다", () => {
  // 온라인 신청 줄과 수동처리 줄 모두 cash_pending_at 이 먼저, 없을 때만 completed_at 이다.
  expect(
    viewBody.match(
      /COALESCE\("[rm]"\."cash_pending_at", "[rm]"\."completed_at"\) AS "processed_at"/g,
    ),
  ).toHaveLength(2);
  expect(sql).not.toMatch(
    /cash_pending_at\s*=\s*(now\(\)|null)[^;]*where[^;]*status\s*=\s*'cash_pending'/i,
  );
});
