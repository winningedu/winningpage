// 입결, 모집요강, 공개 설정, 목표 대학 검색의 공개 읽기 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/admission", admission) 로 붙인다.
// 모두 로그인 없이 읽는 자료다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { publicFactory } from "../../_lib/hono/factory.js";
import { activeYear } from "./active-year.js";
import { appSetting } from "./app-setting.js";
import { guidelineResource } from "./guideline-resource.js";
import { guidelineResourceIndex } from "./guideline-resource-index.js";
import { guidelineUniversities } from "./guideline-universities.js";
import { resultDepartments } from "./result-departments.js";
import { resultRows } from "./result-rows.js";
import { resultTrending } from "./result-trending.js";
import { resultUniversities } from "./result-universities.js";
import { universityDepartments } from "./university-departments.js";
import { universitySearch } from "./university-search.js";

export const admission = publicFactory
  .createApp()
  .route("/active-year", activeYear)
  .route("/app-setting", appSetting)
  .route("/guideline-resource", guidelineResource)
  .route("/guideline-resource-index", guidelineResourceIndex)
  .route("/guideline-universities", guidelineUniversities)
  .route("/result-departments", resultDepartments)
  .route("/result-rows", resultRows)
  .route("/result-trending", resultTrending)
  .route("/result-universities", resultUniversities)
  .route("/university-departments", universityDepartments)
  .route("/university-search", universitySearch);
