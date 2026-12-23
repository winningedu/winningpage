// 입결, 모집요강, 공개 설정, 목표 대학 검색의 공개 읽기 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/admission", admission) 로 붙인다.
// 모두 로그인 없이 읽는 자료다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { publicFactory } from "#api/_lib/hono/factory.js";
import { activeYear } from "#api/_routes/admission/active-year.js";
import { appSetting } from "#api/_routes/admission/app-setting.js";
import { guidelineResource } from "#api/_routes/admission/guideline-resource.js";
import { guidelineResourceIndex } from "#api/_routes/admission/guideline-resource-index.js";
import { guidelineUniversities } from "#api/_routes/admission/guideline-universities.js";
import { resultDepartments } from "#api/_routes/admission/result-departments.js";
import { resultRows } from "#api/_routes/admission/result-rows.js";
import { resultTrending } from "#api/_routes/admission/result-trending.js";
import { resultUniversities } from "#api/_routes/admission/result-universities.js";
import { universityDepartments } from "#api/_routes/admission/university-departments.js";
import { universitySearch } from "#api/_routes/admission/university-search.js";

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
