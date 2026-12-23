// 학부모 직접 결제 마이그레이션 회귀 테스트(decisions (1)-1, (1)-2, (1)-3, (3)-1).
// 새 함수 하나만 추가한다: 기존 함수를 다시 만들지 않고, 권한과 오류 코드와 호출 경로를 잠근다.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

function read(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

const sql = read("_parent_purchase.sql");

const SIGNATURE = "public.fn_parent_create_purchase(uuid, jsonb, uuid[])";

describe("fn_parent_create_purchase 마이그레이션", () => {
  test("함수 하나만 만들고 기존 함수를 다시 만들지 않는다", () => {
    const creates = sql.match(/create (?:or replace )?function [\w.]+/gi);
    expect(creates).toEqual([
      "create or replace function public.fn_parent_create_purchase",
    ]);
  });

  test("호출자 토큰으로 부르는 SECURITY DEFINER 함수이고 search_path 를 고정한다", () => {
    expect(sql).toContain("security definer");
    expect(sql).toContain("set search_path to 'public', 'pg_temp'");
    expect(sql).toContain("v_caller          uuid := auth.uid()");
  });

  test("anon 은 닫고 authenticated 만 연다(문장 하나에 대상 하나)", () => {
    expect(sql).toContain(
      `revoke all on function ${SIGNATURE} from public, anon;`,
    );
    expect(sql).toContain(
      `grant execute on function ${SIGNATURE} to authenticated;`,
    );
    expect(sql).not.toMatch(/grant [^;]*\bservice_role\b/i);
  });

  test.each([
    ["WC185", "학부모 회원이 아님"],
    ["WC186", "연결된 자녀가 아님"],
    ["WC187", "본인 구매에 허용되지 않은 상품"],
    ["WC188", "본인 구매에 쿠폰"],
    ["WC054", "빈 상품 목록"],
    ["WC056", "판매할 수 없는 상품"],
    ["WC064", "기관 한정 상품"],
    ["WC065", "판매 종료"],
    ["WC067", "추가 이용권"],
    ["WC068", "수량"],
    ["WC001", "금액"],
  ])("%s (%s) 를 던진다", (code) => {
    expect(sql).toContain(`errcode = '${code}'`);
  });

  test("노출 마감 일자가 신청자 시간대의 오늘보다 지난 상품은 WC065 로 막는다", () => {
    const loop = sql.slice(sql.indexOf("for v_prod in"));
    expect(loop).toContain("p.display_ends_on");
    expect(loop).toContain("or p.display_ends_on is not null");
    expect(loop).toContain(
      "public.fn_local_date(now(), (select pr.time_zone from public.profiles pr where pr.id = v_caller))",
    );
    expect(loop).toMatch(
      /> v_prod\.display_ends_on then\s+raise exception 'product_sale_ended' using errcode = 'WC065';/,
    );
  });

  test("자녀용 주문의 쿠폰은 fn_respond_enrollment 가 적용한다", () => {
    expect(sql).toContain(
      "perform public.fn_respond_enrollment(v_order_id, true, null, p_coupon_ids);",
    );
  });

  test("이용자 단위 advisory lock 으로 동시 요청을 직렬화한다", () => {
    expect(sql).toContain(
      "pg_advisory_xact_lock(hashtextextended(p_user_id::text, 101))",
    );
  });

  test("본인 구매는 self 모양이고 자녀용은 parent_pays 모양이다", () => {
    expect(sql).toContain(
      "case when v_self then 'self' else 'parent_pays' end",
    );
    expect(sql).toContain(
      "case when v_self then 'approved' else 'requested' end",
    );
  });

  test("이용자가 null 이면 v_self 를 정하기 전에 WC186 으로 막는다", () => {
    const nullGuard = sql.indexOf("p_user_id is null");
    expect(nullGuard).toBeGreaterThan(-1);
    expect(nullGuard).toBeLessThan(sql.indexOf("v_self := "));
    expect(sql.slice(nullGuard, nullGuard + 200)).toContain("WC186");
  });

  test("본인 구매는 상품의 program_key 와 번들 구성 program_key 도 진단과 성장설계로 제한한다", () => {
    expect(sql).toContain("p.program_key, '') not in ('diagnose', 'growth')");
    expect(sql).toContain("bi.program_key not in ('diagnose', 'growth')");
  });

  test("자녀용 주문은 같은 이용자의 겹치는 서비스 열린 요청을 대체한다", () => {
    expect(sql).toContain("superseded_by_order_id = v_order_id");
    expect(sql).toContain("o.student_profile_id = p_user_id");
    expect(sql).toContain("o.id <> v_order_id");
  });

  test("데이터 문장이 없다(마이그레이션은 스키마만)", () => {
    const outsideBody = sql.replace(/as \$\$[\s\S]*?\$\$;/, "");
    expect(outsideBody).not.toMatch(/^\s*(?:update|delete|insert)\s/im);
  });
});
