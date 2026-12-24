import { describe, expect, test } from "vitest";
import {
  createPostBody,
  listQuery,
  postDetailSchema,
  postListSchema,
  QNA_DB_ERROR,
  QNA_ERROR,
  updatePostBody,
} from "#shared/qna/posts.js";

const A = "3f2b8c1e-9d4a-4b6e-8a1c-0e5d7f9a2b3c";
const B = "4a1c0e5d-7f9a-4b3c-9d4a-3f2b8c1e2b6e";
const INTRO = {
  orgName: "위닝고",
  orgType: "school",
  contactName: "담당자",
  expectedUsers: 30,
};
const base = {
  kind: "usage",
  title: "제목",
  body: "본문",
  isSecret: true,
  intro: null,
  attachmentIds: [],
};

const ok = (
  schema: { safeParse: (v: unknown) => { success: boolean } },
  v: unknown,
) => schema.safeParse(v).success;

describe("createPostBody", () => {
  test("도입 문의는 도입 칸 4개를 받고, 이용과 기타는 도입 칸이 null 이다", () => {
    expect(ok(createPostBody, { ...base, kind: "intro", intro: INTRO })).toBe(
      true,
    );
    expect(ok(createPostBody, { ...base, kind: "intro", intro: null })).toBe(
      false,
    );
    expect(ok(createPostBody, { ...base, kind: "usage", intro: INTRO })).toBe(
      false,
    );
    expect(ok(createPostBody, { ...base, kind: "etc" })).toBe(true);
  });

  test("제목, 기관명, 담당자 이름은 줄바꿈 같은 제어 문자를 받지 않고 본문은 받는다", () => {
    const intro = (over: Record<string, unknown>) =>
      ok(createPostBody, {
        ...base,
        kind: "intro",
        intro: { ...INTRO, ...over },
      });
    expect(intro({ contactName: "박담당\n[긴급] 가짜 줄" })).toBe(false);
    expect(intro({ orgName: "A학교\r\nB" })).toBe(false);
    expect(intro({ orgName: "A\tB" })).toBe(false);
    expect(ok(createPostBody, { ...base, title: "첫줄\n둘째" })).toBe(false);
    expect(ok(createPostBody, { ...base, body: "첫줄\n둘째" })).toBe(true);
  });

  test("도입 칸: 기관 유형은 넷 중 하나, 예상 인원은 1 이상 정수, 이름은 비울 수 없다", () => {
    const intro = (over: Record<string, unknown>) =>
      ok(createPostBody, {
        ...base,
        kind: "intro",
        intro: { ...INTRO, ...over },
      });
    expect(intro({ orgType: "academy" })).toBe(false);
    expect(intro({ expectedUsers: 0 })).toBe(false);
    expect(intro({ expectedUsers: 1.5 })).toBe(false);
    expect(intro({ orgName: "  " })).toBe(false);
    expect(intro({ contactName: "" })).toBe(false);
  });

  test("제목은 앞뒤 공백을 자르고 1~100자, 본문은 1~3000자다", () => {
    expect(createPostBody.parse({ ...base, title: "  제목  " }).title).toBe(
      "제목",
    );
    expect(ok(createPostBody, { ...base, title: " " })).toBe(false);
    expect(ok(createPostBody, { ...base, title: "가".repeat(100) })).toBe(true);
    expect(ok(createPostBody, { ...base, title: "가".repeat(101) })).toBe(
      false,
    );
    expect(ok(createPostBody, { ...base, body: "가".repeat(3000) })).toBe(true);
    expect(ok(createPostBody, { ...base, body: "가".repeat(3001) })).toBe(
      false,
    );
    expect(ok(createPostBody, { ...base, body: "\n " })).toBe(false);
  });

  test("첨부 id 는 uuid 5개까지이고 중복이면 거절한다", () => {
    expect(ok(createPostBody, { ...base, attachmentIds: [A, B] })).toBe(true);
    expect(ok(createPostBody, { ...base, attachmentIds: [A, A] })).toBe(false);
    expect(ok(createPostBody, { ...base, attachmentIds: ["x"] })).toBe(false);
    expect(
      ok(createPostBody, {
        ...base,
        attachmentIds: Array(6)
          .fill(0)
          .map((_, i) => A.slice(0, -1) + i),
      }),
    ).toBe(false);
  });

  test("이름과 소속은 받지 않는다(서버가 프로필에서 채운다)", () => {
    expect(ok(createPostBody, { ...base, authorName: "남" })).toBe(false);
  });
});

describe("updatePostBody", () => {
  const { kind: _kind, ...patch } = base;

  test("유형은 바꿀 수 없어 받지 않는다", () => {
    expect(ok(updatePostBody, patch)).toBe(true);
    expect(ok(updatePostBody, { ...patch, kind: "usage" })).toBe(false);
  });

  test("남길 첨부 전체 목록에 중복 id 가 있으면 거절한다", () => {
    expect(ok(updatePostBody, { ...patch, attachmentIds: [A, B] })).toBe(true);
    expect(ok(updatePostBody, { ...patch, attachmentIds: [B, B] })).toBe(false);
  });
});

describe("listQuery", () => {
  test("쪽은 1부터, 유형 필터, 제목 검색어, 내 문의", () => {
    expect(
      listQuery.parse({ page: "2", kind: "intro", q: " 가입 ", mine: "true" }),
    ).toEqual({
      page: 2,
      kind: "intro",
      q: "가입",
      mine: true,
    });
    expect(listQuery.parse({})).toEqual({ page: 1, mine: false });
    expect(ok(listQuery, { page: "0" })).toBe(false);
    expect(ok(listQuery, { kind: "faq" })).toBe(false);
  });

  test("쪽은 상한이 있다", () => {
    expect(ok(listQuery, { page: "10000" })).toBe(true);
    expect(ok(listQuery, { page: "10001" })).toBe(false);
  });
});

describe("응답", () => {
  test("목록 행: 비밀글 표시와 미게시 표시와 가린 작성자 이름", () => {
    const parsed = postListSchema.parse({
      items: [
        {
          id: A,
          number: 12,
          kind: "usage",
          title: "내 이름이 들어간 제목",
          locked: true,
          unpublished: true,
          authorName: "김*준",
          status: "waiting",
          createdAt: "2026-12-04T01:00:00.000Z",
          isMine: false,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 10,
    });
    expect(parsed.items[0]).toMatchObject({
      title: "내 이름이 들어간 제목",
      locked: true,
      unpublished: true,
    });
  });

  test("비회원 상세에는 첨부 칸이 없고, 본인 글이 아니면 own 이 null 이다", () => {
    const detail = {
      id: A,
      number: 12,
      kind: "intro",
      title: "제목",
      body: "본문",
      isSecret: false,
      authorName: "김*준",
      status: "received",
      createdAt: "2026-12-04T01:00:00.000Z",
      isMine: false,
      answer: null,
      own: null,
    };
    expect(postDetailSchema.parse(detail).attachments).toBeUndefined();
    expect(
      ok(postDetailSchema, {
        ...detail,
        isMine: true,
        attachments: [
          {
            id: B,
            originalName: "a.pdf",
            mime: "application/pdf",
            byteSize: 10,
          },
        ],
        own: { authorOrg: null, intro: INTRO, redacted: true },
      }),
    ).toBe(true);
  });
});

describe("QNA_DB_ERROR", () => {
  test("정의자 함수의 SQLSTATE 를 상태 코드와 problem code 로 잇는다", () => {
    expect(QNA_DB_ERROR).toEqual({
      WC111: { status: 429, code: QNA_ERROR.POST_RATE_LIMITED },
      WC112: { status: 400, code: QNA_ERROR.ATTACHMENT_INVALID },
      WC113: { status: 400, code: QNA_ERROR.ATTACHMENT_LIMIT },
    });
  });
});
