import { describe, expect, test } from "vitest";
import { QNA_ERROR } from "../../../shared/qna/posts.js";
import { QNA_UPLOAD_ERROR } from "../../../shared/qna/uploads.js";
import { qnaCodeMessage } from "./errors";

const GENERIC = qnaCodeMessage("unknown_code");

describe("qnaCodeMessage", () => {
  test("서버가 사용자에게 보내는 게시판과 첨부 코드마다 전용 문구가 있다", () => {
    const codes = [
      ...Object.values(QNA_ERROR),
      ...Object.values(QNA_UPLOAD_ERROR),
    ];
    const missing = codes.filter((code) => qnaCodeMessage(code) === GENERIC);
    expect(missing).toEqual([]);
  });
});
