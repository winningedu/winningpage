// 온라인문의 게시판 표(qna_posts, qna_attachments)와 정의자 함수의 스키마와 권한. 마이그레이션 텍스트만 본다.
// 함수 동작은 scripts/qna-board.spec.sql 이 CI 로컬 DB 에서 본다.
import { describe, expect, test } from "vitest";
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
    expect(sql).not.toMatch(new RegExp(`create policy [^;]* on public\\.${table}\\b`));
    expect(sql).toContain(
      `revoke all on table public.${table} from public, anon, authenticated;`,
    );
    expect(sql).toContain(`grant all on table public.${table} to service_role;`);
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
    expect(ddl).toContain("kind text not null check (kind in ('intro', 'usage', 'etc'))");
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
    expect(ddl).toContain("check ((answer_body is null) = (answered_at is null))");
  });

  test("제목 100자, 본문 3000자", () => {
    expect(ddl).toContain("title text not null check (char_length(title) between 1 and 100)");
    expect(ddl).toContain("body text not null check (char_length(body) between 1 and 3000)");
  });

  test("모든 쓰기에서 updated_at 을 now() 로 맞추는 before update 트리거가 있다", () => {
    expect(sql).toContain(
      "create or replace trigger trg_qna_posts_updated_at before update on public.qna_posts for each row execute function public.fn_qna_posts_touch_updated_at();",
    );
    expect(sql).toContain("new.updated_at := now();");
  });

  test("목록, 내 문의와 시간당 등록 수, 3년 정리용 인덱스가 있다", () => {
    expect(sql).toContain("create index qna_posts_created_at_idx on public.qna_posts (created_at);");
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
