# winningpage Repo Rules

Repo-specific facts and exceptions. General placement and naming rules live in the user's shared rules; this file wins on conflict. Update it in the same PR when the structure it describes changes.

## Structure

pnpm monorepo (`pnpm-workspace.yaml`: `apps/*`, `packages/*`, `scripts`, `tests`, `e2e`).

- `apps/web` (`@winning/web`): the browser app (`src/`, `public/`, `index.html`, `vite.config.js`).
- `apps/api` (`@winning/api`): server code.
- `packages/shared` (`@winning/shared`): zod contracts. `packages/core` (`@winning/core`): pure logic.
- Tests: each package has its own `vitest.config.ts`, and the root `vitest.config.ts` collects them (`projects`) plus `tests/`, `scripts/`, `supabase/`, `e2e/`. Shared settings live in `vitest.base.ts`, `vitest.node.ts`, `vitest.dom.ts`; package configs inherit them with `extends` path strings. Tests resolve file paths from `import.meta.dirname`, never `process.cwd()`. `pnpm --filter @winning/web test` runs one package.
- `api/`: Vercel entry files only. `vercel.json` stays at the root.
- `supabase/`, `scripts/`, `tests/`, `e2e/`, `docs/` stay at the root. `scripts`, `tests`, `e2e` are workspaces: a library used only there is listed in that folder's `package.json`, not at the root. The root `package.json` keeps repo tools, `@winning/api` (root `api/` entry files), `@winning/shared` (`supabase/` tests), and what `vitest.setup.ts` uses.
- TypeScript is 7.1. Code that needs the old compiler API imports `typescript-api` (alias of `@typescript/typescript6`).
- `apps/web`, `apps/api`, `packages/shared`, `packages/core` each have a `tsconfig.json` that sees only its own runtime types (`web`: browser and `vite/client`; `api`: Node; `shared`, `core`: neither). Tests and test helpers are excluded there and checked by the root `tsconfig.json`. `pnpm typecheck` runs the root and all four.
- Lint is Biome only. In `components/{performance,goal,app-shell}` and `pages/{performance,goal}` of `apps/web/src`, `biome.json` also turns on `useReactCompiler` and the font-size token rule (`noTailwindRestrictedClasses`).

## Placement examples and exceptions

- Domain folders: `apps/api/_lib/goal/`, `apps/api/_lib/inquiry/`, `apps/api/_lib/consult/`, `apps/api/_lib/growth/`, `apps/api/_lib/selfeval/`, `apps/api/_lib/diagnosis/`, `apps/api/_lib/premium-book/`, `apps/web/src/pages/admin/knowledge/`, `apps/web/src/pages/admin/staff/`, `apps/web/src/pages/admin/admission/`, `apps/web/src/pages/admin/column-import/`, `apps/web/src/pages/admin/coupons/`, `apps/web/src/pages/admin/goal/`, `apps/web/src/pages/admin/learning-diagnosis/`, `apps/web/src/pages/admin/members/`, `apps/web/src/pages/admin/mentor/`, `apps/web/src/pages/admin/premium-book/`, `apps/web/src/pages/admin/revenue/`, `apps/web/src/pages/admin/settlement/`, `apps/web/src/pages/admin/tenants/`.
- Feature folders shared by several domains: `apps/api/_lib/ai/` (gemini, sdkAdapter, telemetry), `apps/api/_lib/messaging/` (aligo, alimtalk).
- Shared top-level files: `handler.ts`, `http*.ts`, `supabaseAdmin.ts`, `serviceAccess.ts`, `programAccess.ts`, `phoneCode.ts`, `memberTimeZone.ts`, `niceIdentity.ts`, `outbound.ts`, `adminAuth.ts`, `cronAuth.ts`, `site.ts`, `usageBasis.ts`.
- Whether a member's usage is charged to the organization or to a personal pass is asked only through `_lib/usageBasis.ts`. New charges use `readChargeBasis`; refunds, saves, and already-counted checks use `readChargedBasis`. Read it once per request and pass the value on. Never decide it with `isSchoolmentorSite()`.
- Differences between the two sites live only in `packages/core/sites/sites.ts`. Code reads those switches and values and never compares against `winning` or `schoolmentor` itself; `packages/core/sites/nameComparisons.test.ts` fails on a new comparison.
- `packages/shared` (`@winning/shared`) holds the contract layer used by both the browser and the server: per-domain request and response zod schemas, their types, codes, and limits (`packages/shared/<domain>/`). No React, no DOM, no Node-only modules (`node:*`), no DB client, no `@/` alias. `packages/shared` imports nothing from `apps/*` or `packages/core`. `apps/web` never imports `@winning/api` and `apps/api` never imports `@winning/web` (`packages/shared/boundaries.test.ts` enforces both at 0).
- `packages/core` (`@winning/core`) holds pure TS logic used by both the browser and the server. No React, no DOM, no Node-only modules (`node:*`, tests excepted), no DB client, no `@/` alias, no `process.env`; it may import `@winning/shared` and never `apps/*`.
- No relative module specifiers in `apps/web/src`, `apps/api`, root `api/`, `packages/shared`, `packages/core` (`packages/shared/boundaries.test.ts` enforces 0). Across packages import `@winning/shared/...`, `@winning/core/...`, `@winning/api/...`. Inside a package use its own alias: `@/` in `apps/web/src`, `#api/*.js` in `apps/api`, `#shared/*.js` in `packages/shared`, `#core/*.js` in `packages/core`; every `#` specifier ends in `.js`. File-path strings (`new URL`, `path.join`, `readFileSync`) stay relative. `scripts/`, `tests/`, `supabase/` import code under `apps/` and `packages/` as `@winning/<package>/...` with the file extension, and declare that package in their `package.json` (`supabase/` uses the root one). Relative specifiers are only for files outside those packages (same folder, root `api/`, `supabase/grants`, `tests/fixtures`); `scripts/` keeps `.ts`. Tests that need both web and server code, or files outside `apps/` and `packages/`, go in `tests/`.
- Boundary rules (`packages/shared/boundaries.test.ts`):
  1. `#shared/` is used only inside `packages/shared`, `#core/` only inside `packages/core`.
  2. No `package.json` `imports` entry points outside its own folder (`./`). Rules 1 and 2 prevent modules silently missing from the function bundle.
  3. `packages/*` never import `@winning/api` or `@winning/web`, and `packages/shared` never imports `@winning/core`.
  4. `apps/web` never imports `@winning/api`, and `apps/api` never imports `@winning/web`.
  5. Non-test files in `apps/*` and `packages/*` import only the external packages listed in their own `package.json`. Root `api/` entry files import no external package except `@winning/api`. A test file is one whose name matches `/\.(test|testkit)\.|[tT]est(Kit|Utils|Helpers|Router)\.tsx?$/`.
  6. `scripts/`, `tests/`, `supabase/` never reach into `apps/` or `packages/` with a relative specifier.
- `packages/core/diagnosis-v3/` is the diagnosis engine.
- `packages/core/concurrency/` holds the read helpers (`allInOrder`, `mapBounded`, `startEarly`): start independent reads together, then check results in the original order so error priority stays the same.
- `apps/api/_lib/types.ts` holds server types used by two or more api domains that never cross HTTP (for example `UserEnv`, `UploadField`). A type that crosses HTTP comes from a `packages/shared` zod schema; a type used by one domain stays in that domain.
- Cross-domain import example: growth reads `#api/_lib/goal/repo.js`. Never hoist it to hide the dependency.
- Six camelCase folders are legacy (`mentorApply`, `routeGuards`, `admissionResults`, `premiumBook`, `growthLanding`, `selfevalLanding`). Never add more.
- Admin menu keys (`aiTelemetry`, `knowledgeEvals`) are DB keys and may be camelCase. Keep them separate from folder names.

## Naming

- Components PascalCase (`BulkPanel.tsx`), other `.ts` camelCase, `apps/api/_routes/` route files kebab-case (`send-phone-code.ts`).

## api/ and apps/api/

- Root `api/` holds only thin Vercel entry files (function `config` stays there; `api/app.ts`, `api/app-30.ts`, `api/app-60.ts`, `api/cron-300.ts`, `api/cron-60.ts` exist only at the root, the other entries re-export a body in `apps/api`).
- `api/tsconfig.json` repeats `strict`, `module`, and `moduleResolution` on purpose. Keep `typeRoots` next to `types`: without it the Vercel builder (TypeScript 7 executable) cannot find the `node` types and every function build fails while `pnpm typecheck:api` passes. The Vercel function builder looks for `module` only in that file, not in what it `extends`, and forces `strict` off when it is missing, so the function build fails while `pnpm typecheck:api` passes.
- `apps/api/_lib/` holds shared server modules. All non-route server code goes here.
- `#api/` specifiers use the `.js` extension. `.ts` breaks production.
- Endpoints are Hono routes with RFC 9457 errors (`application/problem+json`, always a `code`) and zod input through `validate()`. Success bodies are the resource itself with no `ok` field; lists are wrapped in an object (`{ items }`).
- Routes with a time limit use 30 s `api/app-30.ts` or 60 s `api/app-60.ts`. A new limit needs a new `api/app-<n>.ts` entry and a `vercel.json` rewrite.
- Every domain is a Hono sub-app `apps/api/_routes/<domain>/app.ts` mounted under the root app `apps/api/_routes/app.ts`. Admin domains are sub-apps `apps/api/_routes/admin/<domain>.ts` (handlers inline, `const guard = admin({...})` per guard, `.all(path, methodNotAllowed(...))` after the methods, input via `validate()` with the `packages/shared/<domain>/contract.ts` schemas) mounted in `apps/api/_routes/admin/app.ts`. Its paths get a `vercel.json` rewrite to `/api/app` (or `-30`, `-60`) placed before the catch-all `/api/app` rewrite, with the same `..` lookahead. Unknown `/api/*` paths reach the root app's problem 404. `apps/api/_routes/app.test.ts` checks the route table (auth middleware first, 405 Allow) and the rewrites. Shared Hono code is in `apps/api/_lib/hono/`.
- The Hono entries `api/app*.ts` (`export default { fetch: app.fetch }`) are the only general entry functions. Cron targets (`vercel.json` `crons`) share two entries, `api/cron-300.ts` and `api/cron-60.ts` (dispatchers in `apps/api/_routes/cron/`, handlers stay in their own files). A new cron path goes into one dispatcher and its `vercel.json` rewrite before the catch-all; `growth-resume` stays on 60 s because its claim expires after `CLAIM_STALE_SECONDS` (120 s). `report-pdf.ts` (Chromium memory isolation) stays a standalone file in `api/`. `apps/api/_routes/app.test.ts` enforces this.
- URLs are unchanged: `/api/<path>`.
- The `vercel.json` catch-all rewrite excludes paths with a `.` or `..` segment: Vercel matches the raw path but hands the function a normalized `req.url`, so `/api/goal/../change-phone` would otherwise reach the `change-phone` handler.

## Code

- Browser requests to `/api` use `api` from `apps/web/src/lib/http/client.ts` (ky, `retry: 0`) inside react-query `useQuery` / `useMutation`. Pass the query `signal`. Request failures (HTTP error, timeout, network) arrive as `ApiError` (`status`, `code`, `detail`, `supportCode`); a response that fails `.json(schema)` throws ky `SchemaValidationError` instead, which means the client and server contracts disagree. Never add new browser `supabase.from` / `rpc` / `storage` calls or new `apiFetch` callers; `apiFetch` goes away when its last caller moves.
- `packages/shared/http/problem.ts` is the one problem body schema (with `errors` and `zodIssuesToErrors()`), shared by `apps/api` and `apps/web`. Common problem codes are `PROBLEM_CODE` in `packages/shared/http/codes.ts`.
- `pnpm check:http-legacy` enforces the HTTP standard against `scripts/http-legacy.baseline.json`; area migrations shrink it to zero; never raise it.
- 타입 규칙 (소유자 결정 2026-11-27). `pnpm check:type-placement` 가 분류마다 `scripts/type-placement.baseline.json` 의 파일별 수보다 늘어난 것을 막는다.
  1. API 요청과 응답 타입은 `packages/shared/<도메인>` 의 zod 계약(`z.output` / `z.input`)에서만 나온다. 계약 자리에 손으로 쓴 `interface` 나 객체 `type` 을 두지 않는다(`handContractType`: `packages/shared/` 전부, `apps/api/` 와 `apps/web/src/` 는 Request, Response, Body, Payload, Query, Params, Dto 로 끝나는 이름, `apps/api/` 는 Result, View, Row 도, `api.ts`, `queries.ts`, `*Api.ts`, `Payload` 가 든 파일은 이름 무관).
  2. 브라우저 API 응답은 `api.get(...).json(schema)` 로만 파싱한다. 스키마 없는 `.json()`, `.json<T>()`, 응답에 바로 건 `as T` 는 쓰지 않는다(`untypedApiParse`). Hono RPC(`hc<AppType>`)는 쓰지 않는다. 서버와 브라우저가 같은 `packages/shared` zod 계약을 import 하고 ky `.json(schema)` 가 런타임 검증을 맡는다.
  3. 객체 타입은 `interface` 로 쓴다. `type X = { ... }` 는 쓰지 않는다(`objectTypeAlias`). 유니온, 매핑, 조건부, `z.infer` / `z.output` 별칭은 `type` 으로 쓴다.
  4. 한 파일만 쓰는 타입은 그 파일의 import 바로 아래 맨 위에 둔다(`lateTypeDecl`). 함수나 블록 안에서 선언하지 않는다(`localTypeDecl`). 파일 하나만 가져다 쓰는 export 타입은 그 파일로 옮긴다(`singleUseExportedType`; 선언한 파일도 그 타입을 쓰면 쓰는 곳이 둘이라 대상이 아니다). 매개변수, 반환, 변수 표기, 제네릭 인수에 멤버 4개 이상인 인라인 객체 타입을 쓰지 않고 이름을 붙인다(`longInlineObjectType`).
  5. 같은 도메인의 둘 이상 파일이 쓰는 타입은 `<도메인>/types.ts`, 여러 도메인이 쓰면 `packages/shared/` 에 둔다(`sharedTypeOutsideTypesFile`). 다른 도메인의 `types.ts` 를 import 하지 않는다(`crossDomainTypesImport`; 도메인은 `apps/web/src/lib`, `apps/web/src/pages`, `apps/web/src/components`, `apps/api/_lib`, `apps/api/_routes`, `packages/core` 바로 밑 첫 폴더). `types.ts` 에는 타입만 두고 상수와 함수는 다른 파일에 둔다(`runtimeInTypesFile`).
- Node 는 타입만 지우고 실행하므로 코드 생성이 필요한 문법을 쓰지 않는다. `enum` 과 런타임 `namespace` 는 Biome `noEnum`, `noNamespace` 가 오류로 막고, 타입 import 는 `import type` 이다(`useImportType` 오류). `tsconfig.json`, `api/tsconfig.json`, `apps/api/tsconfig.json`, `tsconfig.scripts.json` 은 `strict` 를 켰다(앞의 둘은 2026-12-08, scripts 는 2026-12-10). `tsconfig.json` 은 `verbatimModuleSyntax`, `erasableSyntaxOnly` 도 켰고(2026-12-10), `api/tsconfig.json`, `apps/api/tsconfig.json`, `tsconfig.scripts.json` 은 이를 extends 로 이어받는다.
- baseline 은 줄이기만 하고 절대 올리지 않는다. 도메인이 0이 되면 `--update` 로 baseline 에서 빼고 그 뒤로 0을 지킨다. 새 도메인과 새 파일은 처음부터 0이다.
- 출처: Node TypeScript 문서(nodejs.org/api/typescript.html, 타입 지우기, `verbatimModuleSyntax`, `erasableSyntaxOnly`, enum 과 namespace 제한), TypeScript Handbook Everyday Types(객체 타입은 `interface` 와 `type` 둘 다 가능하며 소유자가 `interface` 로 정함), Biome 규칙 `style/noEnum`, `style/noNamespace`, `style/useImportType`, Hono Validation 가이드(검증기는 입력 검증용이고, 이 저장소는 RPC 타입 대신 공유 zod 계약을 쓴다).

- Dialogs use `DialogContentBox` / `AlertDialogContentBox` from `apps/web/src/components/DialogContentBox.tsx`, never `DialogContent` / `AlertDialogContent` from `apps/web/src/components/ui/` directly (Biome `noRestrictedImports` enforces it).
- pnpm only. Never run npm install or yarn.
- `pnpm-workspace.yaml` sets `disallowWorkspaceCycles` (install fails on a cycle between workspace packages) and `catalogMode: strict` (`pnpm add` writes `catalog:` and adds a missing entry to the catalog; a version outside a listed range fails). A hand edit of `package.json` is not checked.
- No fallback constants. Missing data means do not render, or surface an error.

## Lists (owner decision 2026-12-23)

새 목록은 처음부터 이 규칙을 지킨다. 아직 옮기지 않은 목록은 그 목록을 옮기는 PR 에서 맞춘다. 행 수나 응답 크기로 예외를 두지 않는다.

1. 검색, 필터, 정렬, 건수, 쪽 나눔은 DB 가 한다. 전부 읽어 메모리에서 `paginate`, `slice`, `filter` 하지 않는다.
2. 쪽은 쪽 번호와 `count: "exact"` 로 나눈다. 커서와 무한 스크롤은 쓰지 않는다. 서버는 `apps/api/_lib/db/readPage.ts` 로 읽는다.
3. 정렬은 그 목록의 유일한 열(보통 `id`)로 끝난다.
4. 목록 응답에는 화면이 쓰는 열만 이름을 적어 담는다. 전체 행이 필요하면 한 행 조회로 따로 받는다.
5. 가리지 않는 열은 `keywordOr`(`apps/api/_lib/db/koreanPattern.ts`)로 찾는다. 숫자 열은 `eq` 다. 검색할 열은 목록마다 적고 안내 문구를 거기에 맞춘다. 검색어는 `packages/shared/common/keyword.ts` 로 25자까지 자른다.
6. 가리는 열은 화면에 보이는 값만 찾는다. 전화는 뒤 4자리이고, 7자리 미만 번호와 가린 이메일은 찾지 않는다.
7. 쪽 번호는 주소에 두고 `packages/shared/common/pagination.ts` 로 읽는다. 한 화면에 표가 둘이면 키를 나눈다. 검색어나 필터를 바꾸면 한 번의 이동으로 1쪽이 된다. 없는 쪽이면 서버는 200, 빈 `items`, 실제 `total` 을 주고 화면은 1쪽으로 옮긴다.
8. 검색 요청은 입력이 300 ms 멈춘 뒤 보낸다. 새 쪽이 올 때까지 이전 쪽을 흐리게 두고(`keepPreviousData`), 스켈레톤은 처음 열 때만 보인다.
9. CSV 와 엑셀은 서버가 같은 조건으로 전체를 내보낸다. 가리는 열이 있으면 download 권한과 감사 기록을 거친다.
10. 쪽 이동은 `apps/web/src/components/Pager.tsx` 하나를 쓴다. 한 쪽은 관리자 20행, 콘솔 50행, 고객 게시판 10행, 모집요강 15행이고 크기 선택 메뉴는 없다.
11. 표 위의 요약, 탭 건수, 필터의 보기 목록은 받은 행에서 만들지 않고 따로 조회한다.
12. 필터는 검색어와 같은 요청에 실어 서버가 건다. 날짜 기준은 요청의 시간대로 자른다. 화면과 라우트 선받기는 같은 조회 옵션 함수를 쓴다.
13. 목록 응답을 통째로 받아 다른 일에 쓰는 화면은 그 목록에 쪽 나눔을 켜기 전에 한 행 조회나 보기 목록 조회로 떼어 낸다.

## DB

- Migrations (`supabase/migrations/`) hold schema only. No data statements, including inside DO blocks (CI lint `scripts/check-migration-data-inserts.mjs`).
- Grants and revokes are schema: write them in migrations, one statement per line, following `supabase/README.md` "함수 EXECUTE 권한".
- Create migration files only with `supabase migration new` (CI checks the filename timestamp).
- CI applies migrations to dev and prod. Never run manual `db push`.
- Data changes (names, prices, reference rows, backfills) are not migrations. Follow `supabase/data/README.md`: SQL file in `supabase/data/`, idempotent, natural keys, owner approval, dev first, then prod.
- Never patch data over REST.
- Local DB: `pnpm db:reseed`. No seed.sql, no production seed files.

## Time

- Server (`apps/api`) and DB compute and output in UTC. API instants are ISO 8601 `...Z`.
- The client converts to the browser zone for display and converts input (pickers, "today", ranges) before sending.
- Day, week, and month buckets take an IANA zone argument. Zone source: the viewer's `X-Time-Zone` header for screens, `tenants.time_zone` / `profiles.time_zone` for work with no viewer. Exception: daily and monthly settlement dates, months, and close status are platform-wide and cut in the stored platform zone `app_settings.settlement_time_zone` (owner decision 2026-12-07; value set by data SQL, never in code).
- Calendar dates an operator types (coupon end, banner window, contract) stay `date`.
- Use `packages/core/time/` (TS, shared by the browser and the server) and the DB helpers `fn_local_date`, `fn_day_start`, `fn_add_months`.
- Never hardcode a zone. `pnpm check:time-zone` enforces it against `scripts/time-zone-literals.baseline.json`, which the coordinator shrinks to zero. A line that truly needs a literal carries `tz-literal-ok: <reason>`. Migrations at or before `20261123153447` (the squashed baseline) are already applied, so the check skips them; later migrations are scanned.

## Copy tone (owner decision 2026-12-10)

- Student, parent, teacher, and school-admin screens use 해요체. Mixed forms ("저장하지 못했습니다. 다시 시도해 주세요.") count as wrong and become 해요체.
- Out of scope: hq-admin screens, diagnosis report sentences (packages/core/diagnosis-v3, generated from xlsx), landing testimonial quotes, alimtalk templates (new templates only use 해요체), terms and notices, supabase/data FAQ, AI-generated text.
- Never fix copy repo-wide in one PR. A PR that touches a file fixes that file's in-scope copy.
