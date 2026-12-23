// 온라인문의 게시판 표(qna_posts, qna_attachments)와 정의자 함수의 스키마와 권한. 마이그레이션 텍스트만 본다.
// 함수 동작은 scripts/qna-board.spec.sql 이 CI 로컬 DB 에서 본다.
import fs from "node:fs";
import { describe, expect, test } from "vitest";
import { QNA_HOURLY_POST_LIMIT } from "../../packages/shared/qna/posts.js";
import {
  QNA_BUCKET,
  QNA_FILE_MAX_BYTES,
  QNA_MIME_TYPES,
  QNA_POST_FILE_COUNT,
  QNA_POST_TOTAL_BYTES,
} from "../../packages/shared/qna/uploads.js";
import { MIGRATIONS_SQL } from "./migrationGrants";

const sql = MIGRATIONS_SQL.replace(/\s+/g, " ").toLowerCase();

function tableDdl(table: string): string {
  const start = sql.indexOf(`create table public.${table} (`);
  return sql.slice(start, sql.indexOf(");", start) + 2);
}

describe.each(["qna_posts", "qna_attachments"])("%s", (table) => {
  test("서버 전용이다: RLS 를 켜고 정책 없이 service_role 만 접근한다", () => {
    expect(sql).toContain(
      `alter table public.${table} enable row level security;`,
    );
    expect(sql).not.toMatch(
      new RegExp(`create policy [^;]* on public\\.${table}\\b`),
    );
    expect(sql).toContain(
      `revoke all on table public.${table} from public, anon, authenticated;`,
    );
    expect(sql).toContain(
      `grant all on table public.${table} to service_role;`,
    );
  });

  test("다른 서버 전용 표와 같이 QA 관리자 쓰기 차단 트리거를 단다", () => {
    expect(sql).toContain(
      `create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.${table} for each statement execute function public.fn_block_qa_admin_write();`,
    );
  });

  test("profiles 를 가리키는 외래 키는 모두 on delete set null 이다(탈퇴가 글을 지우지 않는다)", () => {
    const ddl = tableDdl(table);
    const refs = ddl.match(/references public\.profiles\(id\)[^,)]*/g) ?? [];
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ref).toContain("on delete set null");
  });
});

describe("qna_posts", () => {
  const ddl = tableDdl("qna_posts");

  test("목록 번호 identity 시퀀스도 anon, authenticated 에서 회수한다", () => {
    expect(ddl).toContain("number bigint generated always as identity");
    expect(sql).toContain(
      "revoke all on sequence public.qna_posts_number_seq from public, anon, authenticated;",
    );
  });

  test("유형은 도입, 이용, 기타이고 도입 칸 4개는 도입일 때만 모두 있다", () => {
    expect(ddl).toContain(
      "kind text not null check (kind in ('intro', 'usage', 'etc'))",
    );
    expect(ddl).toContain(
      "org_type text check (org_type in ('school', 'institution', 'company', 'group'))",
    );
    expect(ddl).toContain("expected_users integer check (expected_users > 0)");
    expect(ddl).toContain(
      "check ((kind = 'intro' and org_name is not null and org_type is not null and contact_name is not null and expected_users is not null) or (kind <> 'intro' and org_name is null and org_type is null and contact_name is null and expected_users is null))",
    );
  });

  test("상태는 유형에 묶이고, 이용과 기타의 상태는 답변을 따른다", () => {
    expect(ddl).toContain(
      "check ((kind = 'intro' and status in ('received', 'consulting', 'done', 'hold')) or (kind <> 'intro' and status in ('waiting', 'answered')))",
    );
    expect(ddl).toContain(
      "check (kind = 'intro' or ((status = 'answered') = (answered_at is not null)))",
    );
    expect(ddl).toContain(
      "check ((answer_body is null) = (answered_at is null))",
    );
  });

  test("제목 100자, 본문 3000자", () => {
    expect(ddl).toContain(
      "title text not null check (char_length(title) between 1 and 100)",
    );
    expect(ddl).toContain(
      "body text not null check (char_length(body) between 1 and 3000)",
    );
  });

  test("모든 쓰기에서 updated_at 을 now() 로 맞추는 before update 트리거가 있다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_qna_posts_updated_at before update on public.qna_posts for each row execute function public.fn_qna_posts_touch_updated_at();",
    );
    expect(sql).toContain("new.updated_at := now();");
  });

  test("목록, 내 문의와 시간당 등록 수, 3년 정리용 인덱스가 있다", () => {
    expect(sql).toContain(
      "create index qna_posts_created_at_idx on public.qna_posts (created_at);",
    );
    expect(sql).toContain(
      "create index qna_posts_author_created_at_idx on public.qna_posts (author_id, created_at);",
    );
  });
});

describe("qna_attachments", () => {
  const ddl = tableDdl("qna_attachments");

  test("글이 지워질 때 첨부를 함께 지우지 않는다(post_id 는 on delete no action)", () => {
    expect(ddl).toContain(
      "post_id uuid references public.qna_posts(id) on delete no action",
    );
  });

  test("형식은 jpg, png, pdf 이고 크기는 0 보다 크다", () => {
    expect(ddl).toContain(
      "mime text not null check (mime in ('image/jpeg', 'image/png', 'application/pdf'))",
    );
    expect(ddl).toContain("byte_size bigint not null check (byte_size > 0)");
  });

  test("글별 첨부와 24시간 대기 첨부 정리용 인덱스가 있다", () => {
    expect(sql).toContain(
      "create index qna_attachments_post_id_idx on public.qna_attachments (post_id);",
    );
    expect(sql).toContain(
      "create index qna_attachments_pending_created_at_idx on public.qna_attachments (created_at) where post_id is null;",
    );
  });
});

describe("버킷과 data SQL 은 계약의 한도와 같다", () => {
  const read = (path: string) => fs.readFileSync(path, "utf8");
  const dataFile = (suffix: string) => {
    const name = fs
      .readdirSync("supabase/data")
      .find((file) => file.endsWith(suffix));
    if (!name) throw new Error(`supabase/data/*${suffix} 이 없다`);
    return read(`supabase/data/${name}`);
  };

  test("정의자 함수가 계약과 같은 글당 개수, 바이트, 시간당 글 수를 쓴다", () => {
    expect(QNA_POST_TOTAL_BYTES).toBe(QNA_FILE_MAX_BYTES);
    for (const fn of ["fn_qna_create_post", "fn_qna_update_post"]) {
      const start = sql.indexOf(`create or replace function public.${fn}(`);
      const body = sql.slice(start, sql.indexOf("$$;", start));
      expect(body).toContain(
        `if v_count > ${QNA_POST_FILE_COUNT} or v_bytes > ${QNA_POST_TOTAL_BYTES} then`,
      );
    }
    expect(sql).toContain(
      `if v_count >= ${QNA_HOURLY_POST_LIMIT} then raise exception 'qna_post_rate_limited'`,
    );
  });

  test("로컬 버킷(config.toml)과 버킷 data SQL 이 형식과 크기 한도를 계약대로 둔다", () => {
    const toml = read("supabase/config.toml");
    const block = toml.slice(toml.indexOf(`[storage.buckets.${QNA_BUCKET}]`));
    expect(block).toMatch(
      /^\[storage\.buckets\.qna-attachments\]\npublic = false\nfile_size_limit = "30MiB"\n/,
    );
    expect(30 * 1024 * 1024).toBe(QNA_FILE_MAX_BYTES);
    expect(block).toContain(
      `allowed_mime_types = ${JSON.stringify(QNA_MIME_TYPES).replaceAll(",", ", ")}`,
    );

    const bucket = dataFile("_qna_attachments_bucket.sql").replace(/\s+/g, " ");
    expect(bucket).toContain(
      `values ('${QNA_BUCKET}', '${QNA_BUCKET}', false, ${QNA_FILE_MAX_BYTES}, array[${QNA_MIME_TYPES.map((m) => `'${m}'`).join(", ")}])`,
    );
    expect(bucket).toContain("on conflict (id) do update");
  });

  test("스위치는 boolean jsonb 이고, 꺼짐 파일은 있는 값을 두고 켜짐 파일은 덮어쓴다", () => {
    const off = dataFile("_qna_board_enabled_false.sql").replace(/\s+/g, " ");
    const on = dataFile("_qna_board_enabled_true.sql").replace(/\s+/g, " ");
    expect(off).toContain(
      "insert into public.app_settings (key, value) values ('qna_board_enabled', 'false'::jsonb) on conflict (key) do nothing;",
    );
    expect(on).toContain(
      "insert into public.app_settings (key, value) values ('qna_board_enabled', 'true'::jsonb) on conflict (key) do update set value = excluded.value;",
    );
  });

  test("관리자 메뉴 행은 고객안내 관리의 온라인문의다", () => {
    expect(
      dataFile("_admin_resources_qna_posts.sql").replace(/\s+/g, " "),
    ).toContain(
      "insert into public.admin_resources (key, group_title, label, sort_order, is_active) values ('qnaPosts', '고객안내 관리', '온라인문의', 350, true) on conflict (key) do nothing;",
    );
  });
});
