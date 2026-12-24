// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from "vitest";
import { clearDraft, readDraft, saveDraft } from "@/pages/qna/draft";
import type { QnaFormValues } from "@/pages/qna/types";

const VALUES: QnaFormValues = {
  kind: "intro",
  title: "도입 문의드려요",
  body: "본문",
  isSecret: true,
  intro: {
    orgName: "위닝고",
    orgType: "school",
    contactName: "김담당",
    expectedUsers: "120",
  },
  attachments: [{ id: "a1", name: "소개.pdf", byteSize: 10, pending: true }],
};

beforeEach(() => sessionStorage.clear());

// 로그인 만료(결정 21): 제출 때 401 이면 입력을 화면별로 저장하고, 돌아오면 같은 회원일 때만 되살린다(검토 13 N10).
describe("qna 글쓰기 임시 저장", () => {
  test("같은 회원이면 화면별로 저장한 입력을 되살린다", () => {
    saveDraft("write", "u1", VALUES);

    expect(readDraft("write", "u1")).toEqual(VALUES);
    expect(readDraft("edit:p1", "u1")).toBeNull();
  });

  test("다른 회원이면 되살리지 않고 지운다", () => {
    saveDraft("write", "u1", VALUES);

    expect(readDraft("write", "u2")).toBeNull();
    expect(readDraft("write", "u1")).toBeNull();
  });

  test("등록에 성공하면 지운다", () => {
    saveDraft("edit:p1", "u1", VALUES);
    clearDraft("edit:p1");

    expect(readDraft("edit:p1", "u1")).toBeNull();
  });

  test("깨진 값은 지우고 없는 것으로 본다", () => {
    sessionStorage.setItem("qna-draft:write", "{not json");

    expect(readDraft("write", "u1")).toBeNull();
    expect(sessionStorage.getItem("qna-draft:write")).toBeNull();
  });
});
