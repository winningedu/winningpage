// 환불 상태 SQL 스펙(scripts/refund-status.spec.sql) 형식 회귀 테스트(REV-01#12, REV-01#17).
// 스펙은 로컬 DB 에서만 돌 수 있어(공유 스택이라 여기서는 적용하지 않는다) 문장 단위로 형식과 단언 이름을 본다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const specPath = path.join(ROOT, "scripts/refund-status.spec.sql");
const spec = fs.existsSync(specPath) ? fs.readFileSync(specPath, "utf8") : "";

describe("db-migrations-ci 워크플로", () => {
  test("스펙 반복문이 scripts/refund-status.spec.sql 만 돈다", () => {
    const workflow = fs.readFileSync(
      path.join(ROOT, ".github/workflows/db-migrations-ci.yml"),
      "utf8",
    );
    expect(workflow).toContain("scripts/refund-status.spec.sql");
    expect(workflow).not.toContain("scripts/refund-*.spec.sql");
  });
});

describe("scripts/refund-status.spec.sql", () => {
  test("한 트랜잭션이고 마지막 문장이 ROLLBACK 이다", () => {
    expect(spec).toMatch(/^begin;$/m);
    expect(spec.trimEnd()).toMatch(/\nrollback;$/);
    expect(spec.match(/^commit;$/gm)).toBeNull();
  });

  test("단언이 틀리면 예외로 터지는 헬퍼를 쓴다", () => {
    expect(spec).toMatch(/raise exception '\[FAIL\]/);
  });

  test("상태 말 함수의 말마다 단언 이름이 있다", () => {
    for (const name of [
      "fn_order_status_words: 일부 환불",
      "fn_order_status_words: 결제취소 주문의 현금처리중 늦은 입금 환불은 환불대기",
      "fn_order_status_words: 결제 뒤 주문의 현금처리중 온라인 신청은 열린 신청이라 환불대기",
      "fn_order_status_words: 입금기한만료(입금기한이 지난 가상계좌)",
      "fn_order_status_words: 입금기한만료(결제사 원본 EXPIRED)",
      "fn_order_status_words: 환불완료",
      "fn_order_status_words: 결제취소",
    ]) {
      expect(spec, name).toContain(name);
    }
  });

  test("마이페이지 상태 함수는 결제자, 학생, 학부모만 보고 낯선 사람은 못 본다", () => {
    for (const name of [
      "fn_my_order_status: 학부모 결제 주문을 학부모가 본다",
      "fn_my_order_status: 학부모 결제 주문을 학생이 본다",
      "fn_my_order_status: 학생 결제 주문을 결제자(학생)가 본다",
      "fn_my_order_status: 학생 결제 주문을 연결된 학부모가 본다",
      "fn_my_order_status: 낯선 사람은 아무것도 못 본다",
    ]) {
      expect(spec, name).toContain(name);
    }
  });

  test("실패로 닫기는 보낸 적 없거나 확정된 4xx일 때만 닫는다", () => {
    for (const name of [
      "fn_manual_refund_fail_after_lookup: 보낸 적이 없으면 실패로 닫는다",
      "fn_manual_refund_fail_after_lookup: 보냄 표시만 있으면 WC158",
      "fn_manual_refund_fail_after_lookup: 5xx 는 WC158",
      "fn_manual_refund_fail_after_lookup: 408 은 WC158",
      "fn_manual_refund_fail_after_lookup: 429 는 WC158",
      "fn_manual_refund_fail_after_lookup: 처리 중 코드는 WC158",
      "fn_manual_refund_fail_after_lookup: 확정된 4xx 는 실패로 닫는다",
    ]) {
      expect(spec, name).toContain(name);
    }
  });

  test("다시 시도용 조회는 읽기 전용이다", () => {
    expect(spec).toContain("fn_manual_refund_resume: 줄을 바꾸지 않는다");
    expect(spec).toContain("fn_manual_refund_resume: 읽기 전용 함수(stable)");
  });
});
