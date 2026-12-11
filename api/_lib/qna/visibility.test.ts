import { describe, expect, test } from "vitest";
import type { QnaPost } from "#api/_lib/qna/types.js";
import {
  isLocked,
  isMine,
  maskQnaName,
  toDetail,
  toListItem,
} from "#api/_lib/qna/visibility.js";

const ROW: QnaPost = {
  id: "p1",
  number: 7,
  kind: "usage",
  title: "제목",
  body: "본문",
  is_secret: false,
  author_id: "u1",
  author_name: "김하늘",
  author_org: "위닝고",
  status: "waiting",
  created_at: "2026-12-04T01:02:03.000+00:00",
  answer_body: null,
  answered_at: null,
  hidden_at: null,
  redacted_at: null,
  org_name: null,
  org_type: null,
  contact_name: null,
  expected_users: null,
};

describe("이름 가림", () => {
  test.each([
    ["김", "*"],
    ["김하", "김*"],
    ["김하늘", "김*늘"],
  ])("%s 는 %s", (name, masked) => {
    expect(maskQnaName(name)).toBe(masked);
  });
});

describe("보기 규칙", () => {
  test("비밀글이나 숨김 글이 잠긴 글이다", () => {
    expect(isLocked(ROW)).toBe(false);
    expect(isLocked({ ...ROW, is_secret: true })).toBe(true);
    expect(isLocked({ ...ROW, hidden_at: "2026-12-04T00:00:00Z" })).toBe(true);
  });

  test("작성자 id 가 같을 때만 본인 글이고 로그인이 없으면 아니다", () => {
    expect(isMine(ROW, "u1")).toBe(true);
    expect(isMine(ROW, "u2")).toBe(false);
    expect(isMine(ROW, null)).toBe(false);
    expect(isMine({ ...ROW, author_id: null }, null)).toBe(false);
  });

  test("목록: 남의 비밀글도 실제 제목과 자물쇠를 주고 이름은 가리며 Z 시각을 준다", () => {
    const item = toListItem({ ...ROW, is_secret: true }, "u2");
    expect(item).toEqual({
      id: "p1",
      number: 7,
      kind: "usage",
      title: "제목",
      locked: true,
      unpublished: false,
      authorName: "김*늘",
      status: "waiting",
      createdAt: "2026-12-04T01:02:03.000Z",
      isMine: false,
    });
  });

  test("목록: 본인 미게시 글은 제목과 실명을 주고 자물쇠 없이 미게시로 표시한다", () => {
    const item = toListItem(
      { ...ROW, hidden_at: "2026-12-04T00:00:00Z" },
      "u1",
    );
    expect(item).toMatchObject({
      title: "제목",
      locked: false,
      unpublished: true,
      authorName: "김하늘",
      isMine: true,
    });
  });

  test("목록: 어떤 응답에도 작성자 id 와 관리자 칸이 없다", () => {
    const item = toListItem({ ...ROW, author_id: "u1" }, "u2");
    expect(Object.keys(item).sort()).toEqual(
      [
        "authorName",
        "createdAt",
        "id",
        "isMine",
        "kind",
        "locked",
        "number",
        "status",
        "title",
        "unpublished",
      ].sort(),
    );
  });

  test("상세: 남의 글에는 own 이 없고 답변은 Z 시각으로 준다", () => {
    const detail = toDetail(
      {
        ...ROW,
        answer_body: "답",
        answered_at: "2026-12-05T00:00:00+00:00",
        status: "answered",
      },
      "u2",
      undefined,
    );
    expect(detail.own).toBeNull();
    expect(detail.answer).toEqual({
      body: "답",
      answeredAt: "2026-12-05T00:00:00.000Z",
    });
    expect(detail).not.toHaveProperty("attachments");
    expect(detail.authorName).toBe("김*늘");
  });

  test("상세: 본인 글은 own 에 소속, 도입 정보, 가림 여부를 담는다", () => {
    const detail = toDetail(
      {
        ...ROW,
        kind: "intro",
        org_name: "A학교",
        org_type: "school",
        contact_name: "박담당",
        expected_users: 30,
        redacted_at: "2026-12-04T00:00:00Z",
      },
      "u1",
      [],
    );
    expect(detail.own).toEqual({
      authorOrg: "위닝고",
      intro: {
        orgName: "A학교",
        orgType: "school",
        contactName: "박담당",
        expectedUsers: 30,
      },
      redacted: true,
    });
    expect(detail.attachments).toEqual([]);
  });

  test("상세: 도입 글이 아니면 own.intro 는 null", () => {
    expect(toDetail(ROW, "u1", undefined).own?.intro).toBeNull();
  });
});
