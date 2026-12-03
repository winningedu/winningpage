// *_idempotency_keys.sql 의 모양을 텍스트로 본다. 동작은 scripts/security-idempotency-keys.spec.sql 이 CI 로컬 DB 에서 본다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const dir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../migrations",
);
const file = fs
  .readdirSync(dir)
  .find((name) => name.endsWith("_idempotency_keys.sql"));
const sql = file ? fs.readFileSync(path.join(dir, file), "utf8") : "";

const fnBody = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start).toBeGreaterThanOrEqual(0);
  return sql.slice(start, sql.indexOf("$$;", start));
};

describe("idempotency_keys", () => {
  test("마이그레이션 파일이 있다", () => {
    expect(file).toBeDefined();
  });

  test("키는 사용자, 라우트, 키 세 값으로 하나다", () => {
    expect(sql).toMatch(/primary key \(user_id, route, key\)/);
  });

  test("RLS 를 켜고 정책 없이 모든 role 권한을 걷는다", () => {
    expect(sql).toContain(
      "alter table public.idempotency_keys enable row level security;",
    );
    expect(sql).not.toMatch(/create policy [^;]* on public\.idempotency_keys/);
    for (const role of ["public", "anon", "authenticated", "service_role"]) {
      expect(sql).toContain(
        `revoke all on table public.idempotency_keys from ${role};`,
      );
    }
    expect(sql).not.toMatch(/grant [^;]* on table public\.idempotency_keys/);
  });

  test("다른 public 표와 같이 QA 관리자 쓰기 차단 트리거를 단다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.idempotency_keys for each statement execute function public.fn_block_qa_admin_write();",
    );
  });

  test("달러 인용부호는 $$ 다(홀로 선 $ 가 없다)", () => {
    expect(sql.match(/\$\$/g)?.length ?? 0).toBeGreaterThan(0);
    expect(sql.replace(/\$\$/g, "")).not.toMatch(/\$(?![0-9a-z_])/i);
  });
});

describe("fn_idempotency_claim", () => {
  test("definer 함수이고 24시간 지난 행을 100행까지 지운 뒤 insert 충돌로 키를 잡는다", () => {
    const body = fnBody("fn_idempotency_claim");
    expect(body).toContain("security definer");
    expect(body).toContain("set search_path to ''");
    const cleanup = body.indexOf("limit 100");
    const insert = body.indexOf("insert into public.idempotency_keys");
    const conflict = body.indexOf("on conflict do nothing");
    expect(cleanup).toBeGreaterThan(0);
    expect(body).toMatch(/limit 100\s+for update skip locked/);
    expect(insert).toBeGreaterThan(cleanup);
    expect(conflict).toBeGreaterThan(insert);
    expect(body).toContain("interval '24 hours'");
  });
});

describe("처리 중 행은 가로채지 않는다", () => {
  test("임대 시간 인자와 처리 중 행 다시 잡기가 없다", () => {
    expect(sql).not.toMatch(/p_lease_seconds/);
    expect(sql).not.toMatch(/state = 'in_flight' and a\.created_at/);
    expect(sql).toContain(
      "create or replace function public.fn_idempotency_claim(p_user uuid, p_route text, p_key text, p_hash text) returns jsonb",
    );
  });
});

describe("fn_idempotency_complete", () => {
  test("2xx 와 5xx 를 끝난 결과로 저장하고 그 밖은 22023 이다", () => {
    expect(fnBody("fn_idempotency_complete")).toContain(
      "p_status between 200 and 299 or p_status between 500 and 599",
    );
  });
});

describe("fn_idempotency_complete, fn_idempotency_release", () => {
  test("처리 중인 행만 끝내거나 지운다", () => {
    expect(fnBody("fn_idempotency_complete")).toMatch(/state = 'in_flight'/);
    expect(fnBody("fn_idempotency_release")).toMatch(/state = 'in_flight'/);
  });
});
