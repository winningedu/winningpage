import { describe, expect, test } from "vitest";
import {
  hasStudentRecordName,
  STUDENT_RECORD_NAME_MESSAGE,
} from "#shared/common/studentRecord.js";

describe("hasStudentRecordName", () => {
  test.each([
    "생활기록부.pdf",
    "2학년 생기부.jpg",
    "홍길동_학생부.docx",
    "생활 기록부 사본.pdf",
    "생 기 부.png",
  ])("%s 는 막는다", (name) => {
    expect(hasStudentRecordName(name)).toBe(true);
  });

  test("macOS 가 자모로 나눠 보낸 이름(NFD)도 막는다", () => {
    const name = "생활기록부.pdf".normalize("NFD");
    expect(name).not.toContain("생활기록부");
    expect(hasStudentRecordName(name)).toBe(true);
  });

  test.each(["탐구 보고서.pdf", "수행평가 안내문.jpg", "생활 일기.txt"])(
    "%s 는 통과한다",
    (name) => {
      expect(hasStudentRecordName(name)).toBe(false);
    },
  );

  test("문구는 이름을 바꿔 올리라고 알린다", () => {
    expect(STUDENT_RECORD_NAME_MESSAGE).toBe(
      "파일 이름에 생활기록부가 들어 있어 올릴 수 없어요. 직접 쓴 자료라면 이름을 바꿔 올려 주세요.",
    );
  });
});
