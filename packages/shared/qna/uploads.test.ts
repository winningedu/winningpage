import { describe, expect, test } from "vitest";
import {
  checkUploadFile,
  cleanFileName,
  QNA_FILE_MAX_BYTES,
  QNA_FILE_NAME_MAX,
  QNA_UPLOAD_ERROR,
  uploadUrlBody,
} from "#shared/qna/uploads.js";

describe("checkUploadFile", () => {
  const file = (fileName: string, mimeType: string, byteSize = 10) =>
    checkUploadFile({ fileName, mimeType, byteSize });

  test("jpg, jpeg, png, pdf 확장자가 신고 형식과 짝이 맞으면 받는다(대소문자 무관)", () => {
    expect(file("a.jpg", "image/jpeg")).toBeNull();
    expect(file("사진.JPEG", "image/jpeg")).toBeNull();
    expect(file("a.png", "image/png")).toBeNull();
    expect(file("문서.Pdf", "application/pdf")).toBeNull();
  });

  test("허용하지 않는 형식이나 짝이 안 맞는 확장자는 거절한다", () => {
    expect(file("a.gif", "image/gif")).toBe(QNA_UPLOAD_ERROR.FILE_TYPE);
    expect(file("a.png", "image/jpeg")).toBe(QNA_UPLOAD_ERROR.FILE_TYPE);
    expect(file("a.pdf.exe", "application/pdf")).toBe(
      QNA_UPLOAD_ERROR.FILE_TYPE,
    );
    expect(file("pdf", "application/pdf")).toBe(QNA_UPLOAD_ERROR.FILE_TYPE);
  });

  test("이름에 생활기록부가 있으면 거절한다(NFD 포함)", () => {
    expect(file("생기부.pdf".normalize("NFD"), "application/pdf")).toBe(
      QNA_UPLOAD_ERROR.RECORD_BOOK,
    );
  });

  test("파일당 30MB(31457280 바이트)까지 받는다", () => {
    expect(QNA_FILE_MAX_BYTES).toBe(31457280);
    expect(file("a.pdf", "application/pdf", QNA_FILE_MAX_BYTES)).toBeNull();
    expect(file("a.pdf", "application/pdf", QNA_FILE_MAX_BYTES + 1)).toBe(
      QNA_UPLOAD_ERROR.FILE_TOO_LARGE,
    );
  });
});

describe("cleanFileName", () => {
  test("방향 바꾸기 같은 서식 문자(Cf)도 지운다", () => {
    expect(cleanFileName("a\u202Efdp.exe")).toBe("afdp.exe");
    expect(cleanFileName("b\u200B\u2066c.pdf")).toBe("bc.pdf");
  });

  test("경로 문자와 제어 문자를 지우고 앞뒤 공백을 자른다", () => {
    expect(cleanFileName(" ../a/b\\c\u0000\u001f\u007f.pdf ")).toBe(
      "..abc.pdf",
    );
  });

  test("길면 확장자를 남기고 앞을 자른다", () => {
    const name = cleanFileName(`${"가".repeat(300)}.pdf`);
    expect(name.length).toBe(QNA_FILE_NAME_MAX);
    expect(name.endsWith("가.pdf")).toBe(true);
  });
});

describe("uploadUrlBody", () => {
  test("이름, 형식, 크기를 받고 형식은 소문자로 맞춘다", () => {
    expect(
      uploadUrlBody.parse({
        fileName: "a.png",
        mimeType: " Image/PNG ",
        byteSize: 5,
      }),
    ).toEqual({ fileName: "a.png", mimeType: "image/png", byteSize: 5 });
    expect(
      uploadUrlBody.safeParse({
        fileName: "a.png",
        mimeType: "image/png",
        byteSize: 0,
      }).success,
    ).toBe(false);
    expect(
      uploadUrlBody.safeParse({
        fileName: "",
        mimeType: "image/png",
        byteSize: 5,
      }).success,
    ).toBe(false);
  });
});
