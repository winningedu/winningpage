// 게시판, 칼럼, 합격사례 공개 읽기 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/board", board) 로 붙인다.
// 모두 로그인 없이 읽는 공개 자료고, 조회수만 POST 다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { publicFactory } from "../../_lib/hono/factory.js";
import { acceptanceRates } from "./acceptance-rates.js";
import { admissionCase } from "./admission-case.js";
import { admissionCaseLogos } from "./admission-case-logos.js";
import { admissionCases } from "./admission-cases.js";
import { column } from "./column.js";
import { columnCategories } from "./column-categories.js";
import { columns } from "./columns.js";
import { boardRows } from "./rows.js";
import { specialHighschoolCases } from "./special-highschool-cases.js";
import { boardView } from "./view.js";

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
