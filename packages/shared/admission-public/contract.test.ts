// 입결, 모집요강, 대학 검색 읽기 응답 스키마 테스트. 브라우저가 .json(schema) 로 행 모양을 확인한다.
import { describe, expect, it } from "vitest";
import { guidelineUniversitiesResponse } from "#shared/admission-public/guidelines.js";
import {
  resultTrendingResponse,
  resultUniversitiesResponse,
} from "#shared/admission-public/results.js";
import { universitySearchResponse } from "#shared/admission-public/university-search.js";

describe("resultUniversitiesResponse", () => {
  it("집계 뷰의 널 가능한 열을 받고 학과 수가 문자열이면 거부한다", () => {
    expect(
      resultUniversitiesResponse.safeParse({
        items: [
          { university_key: null, university_name: null, dept_count: null },
        ],
      }).success,
    ).toBe(true);
    expect(
      resultUniversitiesResponse.safeParse({
        items: [{ university_key: "k", university_name: "n", dept_count: "3" }],
      }).success,
    ).toBe(false);
  });
});

describe("resultTrendingResponse", () => {
  it("대학 이름과 학과 이름은 필수다", () => {
    expect(
      resultTrendingResponse.safeParse({
        items: [
          {
            university_name: "n",
            department_name: null,
            university_key: null,
            department_key: null,
            logo_url: null,
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("guidelineUniversitiesResponse", () => {
  it("이름이 빠진 행은 거부한다", () => {
    expect(
      guidelineUniversitiesResponse.safeParse({
        items: [
          {
            id: "u1",
            region: "서울",
            created_at: null,
            is_active: true,
            sort_order: null,
            special_group: null,
            updated_at: null,
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("universitySearchResponse", () => {
  it("이름이 null 인 행도 받는다", () => {
    expect(
      universitySearchResponse.safeParse({
        items: [{ university_name: null, department_name: "과" }],
      }).success,
    ).toBe(true);
  });
});
