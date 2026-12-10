// 20261203053747_security_server_only.sql(2단계)의 모양을 마이그레이션 텍스트로 본다. 동작은 scripts/security-server-only.spec.sql 이 CI 로컬 DB 에서 본다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const sql = fs.readFileSync(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../migrations/20261203053747_security_server_only.sql",
  ),
  "utf8",
);

describe("increment_board_view", () => {
  const start = sql.indexOf(
    "create or replace function public.increment_board_view(",
  );
  const body = sql.slice(start, sql.indexOf("$_$;", start));

  test("중복 키는 IP, 날짜, 글로 만들고 user-agent 를 쓰지 않는다", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(body).not.toContain("user-agent");
    expect(body).not.toContain("v_ua");
    expect(body).toMatch(
      /v_viewer_key := md5\(\s*coalesce\(v_ip, 'unknown'\) \|\| '\|' \|\|\s*v_today::text \|\| '\|' \|\| p_source \|\| '\|' \|\| p_id::text\s*\);/,
    );
  });
});

describe("서버 라우트로 옮긴 쓰기의 authenticated 정책을 지운다", () => {
  test.each([
    ["activity_records", "activity_records insert own manual"],
    ["activity_records", "activity_records update own manual"],
    ["activity_records", "activity_records delete own manual"],
    ["student_profiles", "student_profiles insert own"],
    ["student_profiles", "student_profiles update own"],
  ])("%s: %s", (table, policy) => {
    expect(sql).toContain(
      `drop policy if exists "${policy}" on public.${table};`,
    );
  });

  test("읽기 정책은 남긴다", () => {
    expect(sql).not.toContain("activity_records select own linked admin");
    expect(sql).not.toContain("student_profiles select own linked admin");
  });
});

describe("직접 입력 활동 120개 한도는 DB 트리거가 센다", () => {
  test("새 행이 직접 입력일 때만 보고, 수정은 학생이 바뀌었거나 직접 입력으로 바뀐 때만 센다", () => {
    const fn = sql.slice(
      sql.indexOf(
        "create or replace function public.fn_activity_records_manual_cap()",
      ),
    );
    const skipNotManual = fn.indexOf(
      "if new.source_program is distinct from 'manual' then",
    );
    const skipSame = fn.indexOf(
      "if tg_op = 'UPDATE' and old.profile_id = new.profile_id and old.source_program = 'manual' then",
    );
    const lock = fn.indexOf("pg_advisory_xact_lock(");
    expect(skipNotManual).toBeGreaterThan(0);
    expect(skipSame).toBeGreaterThan(skipNotManual);
    expect(lock).toBeGreaterThan(skipSame);
  });

  const start = sql.indexOf(
    "create or replace function public.fn_activity_records_manual_cap()",
  );
  const body = sql.slice(start, sql.indexOf("$$;", start));

  test("학생마다 잠근 뒤 직접 입력 행을 세어 120개면 WC110 으로 거절한다", () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(body).toContain("security definer");
    expect(body).toContain("set search_path to ''");
    const lock = body.indexOf("pg_advisory_xact_lock(");
    const count = body.indexOf("select count(*)");
    const limit = body.indexOf("errcode = 'WC110'");
    expect(lock).toBeGreaterThan(0);
    expect(count).toBeGreaterThan(lock);
    expect(limit).toBeGreaterThan(count);
    expect(body).toMatch(/if v_count >= 120 then/);
  });

  test("넣을 때와 source_program, profile_id 를 바꿀 때 도는 BEFORE 행 트리거다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_activity_records_manual_cap before insert or update of source_program, profile_id on public.activity_records for each row execute function public.fn_activity_records_manual_cap();",
    );
    expect(sql).toContain(
      "revoke all on function public.fn_activity_records_manual_cap() from public, anon, authenticated;",
    );
  });
});

// 학생 추가 반(QA65). 동작은 scripts/b2b-extra-classes.spec.sql 이 CI 로컬 DB 에서 본다.
describe("student_extra_classes 는 서버 전용이다", () => {
  const extra = fs.readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../migrations/20261210014635_extra_classes.sql",
    ),
    "utf8",
  );

  test("RLS 를 켜고 정책 없이 anon, authenticated 권한을 회수하고 service_role 만 접근한다", () => {
    expect(extra).toContain(
      "alter table public.student_extra_classes enable row level security;",
    );
    expect(extra).not.toMatch(
      /create policy [^;]* on public\.student_extra_classes/,
    );
    expect(extra).toContain(
      "revoke all on table public.student_extra_classes from anon;",
    );
    expect(extra).toContain(
      "revoke all on table public.student_extra_classes from authenticated;",
    );
    expect(extra).toContain(
      "grant all on table public.student_extra_classes to service_role;",
    );
  });

  test("다른 서버 전용 표와 같이 QA 관리자 쓰기 차단 트리거를 단다", () => {
    expect(extra).toContain(
      "create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.student_extra_classes for each statement execute function public.fn_block_qa_admin_write();",
    );
  });

  test("반 FK 는 cascade 가 없고 학적 FK 만 cascade 다", () => {
    expect(extra).toMatch(
      /foreign key \(class_id, tenant_id, school_year\) references public\.classes \(id, tenant_id, school_year\),/,
    );
    expect(extra).toContain(
      "references public.student_enrollments (student_id, school_year) on delete cascade",
    );
  });

  test.each([
    "fn_extra_class_add(uuid, uuid, uuid, uuid)",
    "fn_extra_class_remove(uuid, uuid, uuid, uuid)",
  ])("%s 는 service_role 만 실행한다", (fn) => {
    expect(extra).toContain(
      `revoke all on function public.${fn} from public, anon, authenticated;`,
    );
    expect(extra).toContain(
      `grant execute on function public.${fn} to service_role;`,
    );
  });

  test("학생 본인 정책은 extra_add, extra_remove 이력을 제외한다", () => {
    expect(extra).toContain(
      "using (student_id = auth.uid() and kind <> all (array['extra_add', 'extra_remove']));",
    );
  });
});
