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
    "학교 생활 기록부.pdf",
    "학교생활세부사항기록부.pdf",
    "생활_기록부.pdf",
    "생기\u200B부.pdf",
    "학생부.pdf",
    "내 학생부.pdf",
    "학생부_2학년.pdf",
    "학생부 종합본.pdf",
    "학생부종합본.pdf",
    "학생부 교과.pdf",
    "학생부 모음.pdf",
    "학생부모음.pdf",
    "학생부 스캔.pdf",
    "학생부스캔.pdf",
    "학생부 스크린샷.png",
    "학생부 스샷.png",
    "학생부 문서.pdf",
    "생기부.pdf",
    "내생기부최종.pdf",
    "학생부종합전형 제출용 생기부.pdf",
    "학생부종합전형 대비 학생부.pdf",
  ])("%s 는 막는다", (name) => {
    expect(hasStudentRecordName(name)).toBe(true);
  });

  test.each(["생활기록부.pdf", "생기부.pdf", "학생부.pdf"])(
    "macOS 가 자모로 나눠 보낸 %s(NFD)도 막는다",
    (composed) => {
      const name = composed.normalize("NFD");
      expect(name).not.toBe(composed);
      expect(hasStudentRecordName(name)).toBe(true);
    },
  );

  test.each([
    "탐구 보고서.pdf",
    "수행평가 안내문.jpg",
    "생활 일기.txt",
    "학생부회장 공약.pdf",
    "학생부문 수상작.jpg",
    "학생 부스 운영안.pdf",
    "재학생 부모 설명회.pdf",
    "학생, 부모 상담 안내.pdf",
    "학생부모 상담.pdf",
    "학생 부담 완화 안내.pdf",
    "고3학생 부교재 목록.pdf",
    "학생 부스 운영.pdf",
    "학생부회장 활동 보고서.pdf",
    "대학생부문.pdf",
    "학생부종합전형 안내.pdf",
    "학생부종합전형 분석.pdf",
    "학생부교과전형 모집요강.pdf",
    "학생부교과 지원 전략.pdf",
    "학생부전형 지원 전략.pdf",
    "학종(학생부종합) 리포트.pdf",
    "수시카드 리포트_학생부교과.pdf",
    "학생부위주 전형 정리.pdf",
  ])("%s 는 통과한다", (name) => {
    expect(hasStudentRecordName(name)).toBe(false);
  });

  test("문구는 이름을 바꿔 올리라고 알린다", () => {
    expect(STUDENT_RECORD_NAME_MESSAGE).toBe(
      "파일 이름에 생활기록부가 들어 있어 올릴 수 없어요. 직접 쓴 자료라면 이름을 바꿔 올려 주세요.",
    );
  });
});
