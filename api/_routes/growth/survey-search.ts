// GET /api/growth/survey-search?kind=department|university&term=<검색어>
// Authorization: Bearer <access_token>
//
// 성장설계 학생 조사의 희망 학과, 대학 검색(명세 No.30, 31). 브라우저가 입시 결과 색인 뷰를 직접 읽던 일을 옮긴 것이다.
//
//   200 { items }          이름 목록(중복과 빈 값 제외, 최대 12개, 이름순). 검색어가 비면 빈 목록
//   400 VALIDATION_FAILED  kind 가 아니거나 term 이 없거나 100자를 넘음
//
// 색인 뷰(security_invoker)와 원본 admission_results 는 anon 과 authenticated 에 is_active 행만 읽기를 허용한다.
// 뷰가 이미 is_active 행만 모으므로 서비스 롤로 읽어도 같은 행과 같은 열(이름 하나)만 나간다.
// 이 화면은 로그인한 학생만 열어서 인증을 요구한다.

import type { z } from "zod";
import {
  surveySearchQuery,
  type surveySearchResponse,
} from "../../../shared/growth/survey-search.js";
import { searchSurveyNames } from "../../_lib/growth/surveySearch.js";
import { userFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";

const guard = user({
  unhandledMessage: "검색하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
  logLabel: "growth/survey-search",
  headers: { "Cache-Control": "no-store" },
});

export const surveySearch = userFactory
  .createApp()
  .get("/", guard, validate("query", surveySearchQuery), async (c) => {
    const { kind, term } = c.req.valid("query");
    const items = await searchSurveyNames(c.var.supabaseAdmin, kind, term);
    return c.json({ items } satisfies z.output<typeof surveySearchResponse>);
  })
  .all("/", methodNotAllowed("GET"));
