// 환불 학부모 명의 계좌 마이그레이션 회귀 테스트.
// fn_request_refund, fn_respond_refund 는 인자가 늘어 옛 시그니처를 지우고 통째로 다시 만든다. 원래 본문이 그대로 남았는지를 패치 표로 잠근다.

import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../../supabase/migrations",
);

function read(suffix: string): string {
  const file = fs.readdirSync(MIGRATIONS).find((name) => name.endsWith(suffix));
  return file ? fs.readFileSync(path.join(MIGRATIONS, file), "utf8") : "";
}

const sql = read("_refund_parent_named_account.sql");
const baseline = read("_utc_drop_legacy_kst.sql");
const adminStates = read("_refund_admin_states.sql");

// 함수 정의 하나(CREATE 부터 $$; 까지).
function functionBody(source: string, name: string): string {
  const start = source.search(
    new RegExp(
      `create or replace function (?:"public"\\.|public\\.)"?${name}"?\\(`,
      "i",
    ),
  );
  if (start < 0) return "";
  return source.slice(
    start,
    source.indexOf("$$;", source.indexOf("$$", start) + 2) + 3,
  );
}

function applyPatches(source: string, patches: [string, string][]): string {
  return patches.reduce(
    (text, [from, to]) => text.replace(from, () => to),
    source,
  );
}

const REQUEST_PATCHES: [string, string][] = [
  [
    `"p_order_item_ids" bigint[] DEFAULT NULL::bigint[]) RETURNS "public"."refund_requests"`,
    `"p_order_item_ids" bigint[] DEFAULT NULL::bigint[], "p_account_parent_named" boolean DEFAULT false) RETURNS "public"."refund_requests"`,
  ],
  [
    `  -- WC058 , 학부모 본인 신청`,
    `  -- 학생 명의 계좌가 없다는 선택(p_account_parent_named)은 학생이 결제한 가상계좌 주문에만 있다(사용자 결정 2026-12-07).
  -- 토스는 환불계좌 예금주가 결제한 구매자명과 같아야 환불하므로, 학생 명의 계좌가 없으면 학부모 명의 계좌를 받아 어드민이 현금 환급으로 처리한다.
  if p_account_parent_named
     and not ((v_order.raw -> 'virtualAccount') is not null
              and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb
              and v_order.user_id = v_order.student_profile_id) then
    raise exception 'account_parent_named_not_allowed' using errcode = 'WC131';
  end if;

  -- WC058 , 학부모 본인 신청`,
  ],
  [
    `order_item_ids, within_withdrawal, bundle_return_amount, terms_version
  ) values (`,
    `order_item_ids, within_withdrawal, bundle_return_amount, terms_version,
    account_parent_named
  ) values (`,
  ],
  [
    `v_quote.within_withdrawal, v_quote.bundle_return_amount, 'v10'
  )`,
    `v_quote.within_withdrawal, v_quote.bundle_return_amount, 'v10',
    coalesce(p_account_parent_named, false)
  )`,
  ],
];

const RESPOND_PATCHES: [string, string][] = [
  [
    `"p_refund_holder" "text" DEFAULT NULL::"text") RETURNS "public"."refund_requests"`,
    `"p_refund_holder" "text" DEFAULT NULL::"text", "p_account_parent_named" boolean DEFAULT NULL::boolean) RETURNS "public"."refund_requests"`,
  ],
  [
    `        using errcode = 'WC058';
    end if;
`,
    `        using errcode = 'WC058';
    end if;

    -- 학생 명의 계좌가 없다는 선택은 학생이 결제한 가상계좌 주문에만 있다. 신청 때 학생이 고른 값을 학부모가 승인하면서 바꿀 수 있다.
    if coalesce(p_account_parent_named, v_row.account_parent_named)
       and not (v_is_virtual_account and v_order.user_id = v_order.student_profile_id) then
      raise exception 'account_parent_named_not_allowed' using errcode = 'WC131';
    end if;
`,
  ],
  [
    `           refund_holder          = coalesce(p_refund_holder, refund_holder)
`,
    `           refund_holder          = coalesce(p_refund_holder, refund_holder),
           account_parent_named   = coalesce(p_account_parent_named, account_parent_named)
`,
  ],
];

test("refund_requests 에 학부모 명의 계좌 표시 컬럼을 더한다(기본 false, 널 불가)", () => {
  expect(sql).toMatch(
    /alter table public\.refund_requests\s+add column account_parent_named boolean not null default false;/i,
  );
});

test("fn_request_refund 는 옛 시그니처를 지우고 원래 본문에 패치만 더해 다시 만든다", () => {
  expect(sql).toMatch(
    /drop function public\.fn_request_refund\(text, text, text, text, text, bigint\[\]\);/i,
  );
  const old = functionBody(adminStates, "fn_request_refund");
  expect(old).not.toBe("");
  expect(functionBody(sql, "fn_request_refund")).toBe(
    applyPatches(old, REQUEST_PATCHES),
  );
});

test("fn_respond_refund 는 옛 시그니처를 지우고 원래 본문에 패치만 더해 다시 만든다", () => {
  expect(sql).toMatch(
    /drop function public\.fn_respond_refund\(bigint, boolean, text, text, text, text\);/i,
  );
  // 새 정의는 주석의 긴 줄표만 쉼표로 바꿨다(저장소 문자 규칙).
  const old = functionBody(baseline, "fn_respond_refund").replaceAll(
    " \u2014 ",
    ", ",
  );
  expect(old).not.toBe("");
  expect(functionBody(sql, "fn_respond_refund")).toBe(
    applyPatches(old, RESPOND_PATCHES),
  );
});

test("표시는 학생이 결제한 가상계좌 주문에만 허용하고 WC131 로 거절한다", () => {
  expect(sql.match(/errcode = 'WC131'/g)).toHaveLength(2);
  expect(
    sql.match(/v_order\.user_id = v_order\.student_profile_id/g),
  ).toHaveLength(2);
});

test("새 시그니처의 권한을 다시 준다(anon 불가, 한 문장 한 줄)", () => {
  expect(sql).toMatch(
    /^revoke all on function public\.fn_request_refund\(text, text, text, text, text, bigint\[\], boolean\) from public, anon;$/m,
  );
  expect(sql).toMatch(
    /^grant execute on function public\.fn_request_refund\(text, text, text, text, text, bigint\[\], boolean\) to authenticated, service_role;$/m,
  );
  expect(sql).toMatch(
    /^revoke all on function public\.fn_respond_refund\(bigint, boolean, text, text, text, text, boolean\) from public, anon;$/m,
  );
  expect(sql).toMatch(
    /^grant execute on function public\.fn_respond_refund\(bigint, boolean, text, text, text, text, boolean\) to authenticated, service_role;$/m,
  );
});
