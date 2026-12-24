# supabase/ DB 마이그레이션 체계

마이그레이션은 스키마만 담는다. 데이터 변경은 마이그레이션이 아니라 `supabase/data/`의 SQL로
수행한다([data/README.md](data/README.md)). 추적은 supabase CLI가
`supabase_migrations.schema_migrations`로 전담한다.

2026-11-24에 이력 마이그레이션 76개를 스키마 전용 baseline 한 파일
`20261123153447_utc_drop_legacy_kst.sql`로 다시 스쿼시했다(첫 스쿼시는 2026-10-23, 122개를 `20261021014317_busan_oct_extension_goal_gift.sql`로). 원격 DB 3곳이
이미 이 버전을 기록하고 있어 파일명은 유지했다. 이전 파일은 git 이력에 남아 있고, 원격 이력은 이 단일
버전으로 정리했다. baseline에는 `auth.users` 트리거 2개와 `storage.objects` 정책 6개도 들어 있다.

## 구조

| 경로          | 역할                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------- |
| `config.toml` | 로컬 Docker 스택 설정 (PG 17, 포트 54321/54322). storage 버킷 선언 포함, `[db.seed]` 비활성 |
| `migrations/` | 스키마 전용 baseline. 새 변경은 타임스탬프 마이그레이션으로 추가                            |
| `data/`       | 수동 실행 데이터 SQL과 실행 기록                                                            |

마이그레이션에 담는 것: 테이블, 컬럼, 제약, 인덱스, 함수, 트리거, RLS 정책, grant, storage 정책.
데이터 문(최상위 `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`MERGE`/`COPY`, `DO` 블록 안 포함)은 넣지 않는다.
CI의 `scripts/check-migration-data-inserts.mjs`가 이를 차단한다.

## 개발 흐름

```bash
# 로컬 스택 (Docker 필요)
supabase start            # 첫 기동 시 이미지 다운로드

# 로컬 DB를 dev와 정합시키기: reset(스키마 baseline만 재생) 후 dev 데이터 주입
pnpm db:reseed

# 개별 실행이 필요하면
supabase db reset                # 마이그레이션만 재생 (seed.sql 없음)
node scripts/seed-from-dev.mjs   # dev에서 데이터 복사(커밋 안 함)

# 새 마이그레이션
supabase migration new <설명>    # migrations/에 타임스탬프 파일 생성
supabase db reset                # 로컬에서 재생 검증
```

### 마이그레이션 파일명 규칙 (CI `Check new migration timestamps` 강제)

- 파일명은 **반드시 `supabase migration new <설명>`으로 생성**: 접두사는 실제 생성 시각(UTC, `YYYYMMDDHHMMSS`).
  손으로 번호를 매기지 말 것. 특히 **미래 날짜나 `000000` 같은 가짜 시각 금지**.
- 새 파일의 타임스탬프는 베이스 브랜치의 마지막 마이그레이션보다 커야 한다. 베이스가 앞서갔으면
  베이스 최신화 후 파일을 다시 생성(내용 복사)한다.
- 왜: 2026-08-24에 한 브랜치가 다음 날 접두사(`20260825…`)를 먼저 적용시키자, 같은 날 다른 브랜치의
  정상 번호(`20260824000007/8`)가 원격 마지막 버전보다 작아져 `supabase db push`가 거부했고 이후
  모든 push가 연쇄 실패했다. push 워크플로는 이제 `--include-all`로 순서 역전도 적용하지만,
  파일명은 여전히 생성 시각과 일치시켜 재발을 막는다.

`db:reseed`가 dev에서 복사하는 범위:

- 유저 비연관 테이블 전체
- QA 계정(이메일이 `@winning.test`로 끝남)의 로그인 행, profiles, admin_members, 유효한
  program_access_grants(주문 연결은 null 처리), 양쪽이 모두 QA인 parent_child_links

운영 시드 파일은 보관하지 않는다. 새 환경이 필요하면 그 시점에 원본 DB에서 덤프한다.

### 함수 EXECUTE 권한

- 새 public 함수는 anon, authenticated EXECUTE 없이 시작한다(default privileges 로 닫아 둠). service_role 기본 권한은 남아 있어 서버 전용 RPC 는 따로 grant 하지 않아도 된다.
- 브라우저가 로그인 JWT 로 부르는 함수는 마이그레이션에 `grant execute on function ... to authenticated`를 쓴다. 로그인 전 흐름이 부를 때만 anon 도 준다.
- RLS 정책이 쓰는 헬퍼 함수는 정책이 적용되는 모든 role 에 grant 가 필요하다. 정책이 `to authenticated`이면 authenticated, 공개 정책이면 anon 도 준다.
- 서로 호출하는 SECURITY DEFINER 함수끼리는 호출자 권한이 아니라 소유자(postgres) 권한으로 실행되므로 내부 callee 에는 grant 가 필요 없다.
- CI 의 `scripts/check-function-grants.sql`이 재생한 DB 에서 anon 이 SECURITY DEFINER 함수나 uuid 인자 함수를 실행할 수 있으면 실패한다. 허용 목록은 그 파일에 있다.
- 권한 문장은 한 문장을 한 줄에 쓴다. `supabase/grants/functionGrants.test.ts`가 줄 단위로 최종 권한을 읽는다.

## 반영 경로 (수동 `supabase db push`와 SQL Editor 실행 금지)

- PR: `db-migrations-ci.yml`이 로컬 스택 전체 재생 리허설 (`rehearse-migrations` check)
- dev 브랜치 push: `db-push-dev.yml`이 dev DB에 `supabase db push --include-all --yes --remote`
- main 브랜치 push: `db-push-prod.yml`(Winning)과 `db-push-prod-schoolmentor.yml`(Schoolmentor)이 각 prod DB에 `supabase db push --include-all --yes --remote`
- 필요 secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD_DEV`, `SUPABASE_DB_PASSWORD_PROD` (등록 완료)

앱 배포(Vercel)와 DB push는 같은 push 이벤트에 병렬로 돌므로, 파괴적 변경(컬럼 삭제나
rename)은 expand-contract 2단계로 나눠서 이전 코드가 새 스키마와 공존하게 할 것.

## 주의

- CLI v3 의 `db` 명령은 대상을 적지 않으면 로컬 스택에 실행한다. 원격은 `--remote` 또는 `--remote=<ref>` 를 적는다.
- 원격 `supabase db dump --remote`는 storage 스키마 정책을 포함하지 않는다. `storage.objects` 정책 6개는
  세 DB 모두 baseline과 일치한다.
- 시드 화이트리스트(`scripts/seed-from-dev.mjs`)에 유저 데이터 테이블 추가 금지. 예외는 위의
  QA 계정 범위뿐이다.
- `db:reseed`의 dev 접속 정보는 **`.env.seed.local`**(gitignore됨)에 둔다.
  `SUPABASE_URL=https://<dev>.supabase.co` 한 줄. `scripts/seed-from-dev.mjs`는 dev 읽기를
  로그인된 CLI로 하므로 키가 필요 없다. 이 파일이 없으면 `.env.local`을 읽는데, 기본 상태(로컬 블록 활성)에서는
  안전 가드에 걸려 시드가 중단된다.
- **로컬 스택은 워크트리별로 격리되지 않는 공유 자원**이다. `supabase db reset`(=
  `db:reseed`의 첫 단계)은 다른 워크트리나 세션이 로컬 DB에 만들어 둔 데이터까지 전부
  지운다. 병렬 작업 중에는 실행 전에 반드시 확인할 것.

## 알려진 드리프트 (2026-11-24 확인)

- `auth.users` 트리거 2종(`on_auth_user_created`, `on_auth_user_created_coupon_grant`)은 dev에만
  있고 마이그레이션에는 없다. Winning prod와 Schoolmentor prod에는 없다.
- public 스키마의 함수, 테이블, 시퀀스 권한은 드리프트가 없다. 2026-11-24 마이그레이션
  `20261123180742_grant_converge.sql`이 차이 나던 객체 32개를 위 "함수 EXECUTE 권한" 규칙으로 정한 값에
  맞췄고, 그 뒤 dev, Winning prod, Schoolmentor prod의 public 권한 375개가 baseline 재생 DB와 같다.
- 권한을 비교할 때는 공유 로컬 DB가 아니라 새로 재생한 DB와 원격 3곳을 비교한다. 오래된 로컬 DB는
  예전 baseline 재생 결과라 원격보다 넓은 권한이 남아 있을 수 있다.
