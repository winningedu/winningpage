// 게시판, 칼럼, 합격사례 읽기 응답 스키마 테스트. 브라우저가 .json(schema) 로 행 모양을 확인한다.
import { describe, expect, it } from "vitest";
import {
  acceptanceRatesResponse,
  admissionCaseLogosResponse,
  admissionCasesResponse,
  specialHighschoolCasesResponse,
} from "#shared/board/admission-cases.js";
import { columnsResponse } from "#shared/board/columns.js";
import { boardRowsResponse } from "#shared/board/rows.js";

describe("columnsResponse", () => {
  it("published_at 이 null 이어도 받고 모르는 열은 그대로 둔다", () => {
    const parsed = columnsResponse.parse({
      items: [{ id: "g1", title: "제목", published_at: null, tags: ["a"] }],
    });
    expect(parsed.items[0]).toEqual({
      id: "g1",
      title: "제목",
      published_at: null,
      tags: ["a"],
    });
  });

  it("DB 가 null 을 허용하는 category, content, image_url, created_at 도 받는다", () => {
    const parsed = columnsResponse.parse({
      items: [
        {
          id: "g1",
          title: "제목",
          category: null,
          content: null,
          image_url: null,
          created_at: null,
        },
      ],
    });
    expect(parsed.items[0]?.category).toBeNull();
  });

  it("id 가 없거나 조회수가 문자열이면 거부한다", () => {
    expect(columnsResponse.safeParse({ items: [{ title: "x" }] }).success).toBe(
      false,
    );
    expect(
      columnsResponse.safeParse({ items: [{ id: 1, view_count: "3" }] })
        .success,
    ).toBe(false);
  });
});

describe("boardRowsResponse", () => {
  it("널 가능한 열을 받고 제목이 숫자면 거부한다", () => {
    expect(
      boardRowsResponse.safeParse({
        items: [{ id: 1, title: null, is_pinned: null, view_count: 3 }],
      }).success,
    ).toBe(true);
    expect(
      boardRowsResponse.safeParse({ items: [{ id: 1, title: 5 }] }).success,
    ).toBe(false);
  });
});

describe("admissionCasesResponse", () => {
  it("bigint id 와 카테고리를 요구하고 나머지 열은 그대로 둔다", () => {
    const parsed = admissionCasesResponse.parse({
      items: [{ id: 7, category: "susi", is_pinned: true, image_urls: ["u"] }],
    });
    expect(parsed.items[0]?.is_pinned).toBe(true);
    expect(
      admissionCasesResponse.safeParse({
        items: [{ id: "7", category: "susi" }],
      }).success,
    ).toBe(false);
  });
});

describe("specialHighschoolCasesResponse", () => {
  it("id 를 요구하고 나머지 열은 그대로 둔다", () => {
    const parsed = specialHighschoolCasesResponse.parse({
      items: [{ id: "a", school_type: "자사고", year: 2026 }],
      total: 1,
      types: ["자사고"],
    });
    expect(parsed.items[0]?.year).toBe(2026);
    expect(
      specialHighschoolCasesResponse.safeParse({
        items: [{ school_type: "자사고" }],
        total: 1,
        types: [],
      }).success,
    ).toBe(false);
  });
});

describe("acceptanceRatesResponse, admissionCaseLogosResponse", () => {
  it("합격률은 숫자, 로고 불투명도는 숫자 또는 null 만 받는다", () => {
    expect(
      acceptanceRatesResponse.safeParse({ items: [{ year: 2026, rate: "9" }] })
        .success,
    ).toBe(false);
    expect(
      admissionCaseLogosResponse.safeParse({
        items: [
          {
            id: "l1",
            name: "서울대",
            logo_url: "u",
            display_height_rem: null,
            opacity: "1",
            sort_order: 1,
          },
        ],
      }).success,
    ).toBe(false);
  });
});
