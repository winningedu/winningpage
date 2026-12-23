// 게시판, 칼럼, 합격사례 공개 읽기 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/board", board) 로 붙인다.
// 모두 로그인 없이 읽는 공개 자료고, 조회수만 POST 다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { publicFactory } from "#api/_lib/hono/factory.js";
import { acceptanceRates } from "#api/_routes/board/acceptance-rates.js";
import { admissionCase } from "#api/_routes/board/admission-case.js";
import { admissionCaseLogos } from "#api/_routes/board/admission-case-logos.js";
import { admissionCases } from "#api/_routes/board/admission-cases.js";
import { column } from "#api/_routes/board/column.js";
import { columnCategories } from "#api/_routes/board/column-categories.js";
import { columns } from "#api/_routes/board/columns.js";
import { boardRows } from "#api/_routes/board/rows.js";
import { specialHighschoolCases } from "#api/_routes/board/special-highschool-cases.js";
import { boardView } from "#api/_routes/board/view.js";

export const board = publicFactory
  .createApp()
  .route("/acceptance-rates", acceptanceRates)
  .route("/admission-case", admissionCase)
  .route("/admission-case-logos", admissionCaseLogos)
  .route("/admission-cases", admissionCases)
  .route("/column", column)
  .route("/column-categories", columnCategories)
  .route("/columns", columns)
  .route("/rows", boardRows)
  .route("/special-highschool-cases", specialHighschoolCases)
  .route("/view", boardView);
