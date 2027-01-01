# supabase/data/ 데이터 SQL

데이터 변경(상품명, 가격, 참조 행, 백필, 모든 행 값)은 마이그레이션이 아니다. grant 와 revoke 는 스키마라서 마이그레이션에 쓴다([../README.md](../README.md)).
마이그레이션은 스키마만 담는다. 데이터는 이 폴더의 SQL 파일로 수동 실행한다.
`scripts/` 아래의 기존 데이터 SQL(예: `scripts/busan-oct-goal-gift-data.sql`)은 그 자리에 둔다.

## 대상 DB

| 이름              | project ref            |
| ----------------- | ---------------------- |
| dev               | `gjowqdiopinhixfivnkx` |
| Winning prod      | `ykrpjcsubmbenfcnwlzd` |
| Schoolmentor prod | `aalujumpwlnwlemnqrus` |

## 파일 규칙

- 파일명은 `<YYYYMMDDHHMMSS>_<설명>.sql`.
- 파일 머리 주석에 목적과 대상 DB를 적는다.
- 문장은 멱등이어야 한다. 가드를 걸어 다시 실행해도 아무것도 바뀌지 않게 한다.
- 행은 자연 키(slug, code, key)로 지정한다. 하드코딩한 uuid는 쓰지 않는다.
- 접근 기록이 남는 설정을 바꾸는 파일은 `begin` 다음에 `set local app.actor_login_id = 'uwellnow'` 를 둔다. 회원 계정이 없는 uwellnow 직원의 작업이라는 뜻이고, 트리거가 보지 않는 칸은 같은 트랜잭션에서 `admin_access_logs` 행을 직접 넣는다.
- FK로 참조되는 행은 삭제하지 않는다. 예외는 아래 관리자 테이블 절의 `admin_resources` 행 하나다.

## 관리자 테이블

대상은 `admin_members`, `admin_roles`, `admin_role_permissions`, `admin_member_permissions`, `admin_resources` 5개다. 누가 권한을 바꿨는지는 접근 권한 내역이라 3년 보관한다.

- 5개 테이블의 행 변경은 `supabase/data/` 에서만 한다. 스키마 마이그레이션으로 행을 넣거나 지우지 않는다.
- 5개 테이블을 바꾸는 데이터 SQL은 같은 파일, 같은 트랜잭션에서 `admin_access_logs` 행을 넣는다.
- 바꾸는 문을 CTE로 쓰고 `returning` 으로 받은 행이 있을 때만 기록 행을 넣는다. 다시 실행하면 바뀐 행이 없어 기록도 없다.
- 대상 DB 3개(dev, Winning prod, Schoolmentor prod)에서 모두 실행한다.

기록 행의 칸은 아래와 같다.

- `actor_kind` 는 `'hq'`
- `actor_email` 은 실행을 승인한 소유자
- `profile_id` 는 그 이메일로 `profiles` 에서 찾고 없으면 null
- `action` 은 `'settings_change'`
- `resource_key` 는 역할, 권한, 메뉴면 `'adminRoles'`, 관리자면 `'adminMembers'`
- `reason` 은 데이터 SQL 파일 이름과 변경 사유 한 줄
- `meta.before` 와 `meta.after` 에 바뀐 행

`admin_resources` 행은 FK로 참조되지만, 연쇄로 지워질 권한 행을 기록에 담는 조건으로 지울 수 있다. 연쇄 삭제된 행은 `returning` 에 나오지 않으므로 권한 행을 먼저 지우고 메뉴 행을 지운다.

## 실행 절차

1. SQL 파일을 작성하고 대상 DB와 SQL을 소유자에게 보고해 승인을 받는다.
2. 실행 전 값을 조회해 기록한다.
3. dev에서 먼저 실행한다.

   ```bash
   supabase db query -f supabase/data/<file> --remote=<ref>
   ```

   CLI v3 는 대상을 적지 않으면 로컬에서 실행한다. 원격에 쓰는 실행은 확인을 묻는다. 터미널이 아니거나 AI 에이전트가 돌리면 묻지 않고 실패하므로, 1번 승인을 받은 뒤 `--yes` 를 붙인다.

4. 실행 후 값을 조회해 기록한다.
5. 같은 파일을 다시 실행해 변경이 없음을 확인한다.
6. dev 검증 후 같은 절차로 prod에 실행한다.
7. 파일 맨 아래에 실행 기록(날짜, 대상 DB, 전후 행 수)을 주석 블록으로 덧붙이고 PR로 커밋한다.

## QA 계정 차단 켜기(운영 전환)

스쿨멘토 QA 기간에는 QA 계정 차단이 꺼져 있다. 운영 전환 때 아래 순서로 켠다. 스위치는 `app_settings.qa_account_guard_enabled` 하나다.
브라우저 쓰기와 RPC(DB 트리거)와 API 라우트(`fn_is_qa_account`)가 모두 이 값을 읽는다. Vercel 환경 변수 `QA_ACCOUNT_GUARD_ENABLED`는 2026-12-03부터 읽지 않는다.

1. QA 데이터 초기화 데이터 SQL을 실행한다. QA 계정과 QA 기관, 그 안에서 생긴 데이터만 지우고 약관, 콘텐츠, 설정은 남긴다.
2. QA 계정 15개를 다시 만들고 `qa_accounts`에 등록한다(`20261110050000_schoolmentor_qa_accounts.sql`).
3. `app_settings`의 `qa_account_guard_enabled`를 `true`로 바꾸는 데이터 SQL을 실행한다(행이 없으면 꺼짐).
4. `qa-admin`으로 저장을 시도해 "QA 계정이라 이 기능은 작동하지 않아요."가 나오는지 확인한다.
