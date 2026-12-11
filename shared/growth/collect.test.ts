import { describe, expect, test } from "vitest";
import { collectBody } from "#shared/growth/collect.js";

const ID = "3f2b8c1e-9a4d-4e6b-8c2a-1d5e7f9a0b3c";

describe("collectBody summary, commit", () => {
  test("track 만 있으면 directGrades 는 null, current 는 없다", () => {
    expect(collectBody.parse({ action: "summary", track: "고2" })).toEqual({
      action: "summary",
      track: "고2",
      directGrades: null,
    });
  });

  test("직접 입력 평균은 1~9 숫자나 null 이고 학기 키만 받는다", () => {
    const ok = collectBody.parse({
      action: "commit",
      track: "고3",
      directGrades: { "고1-1": 2.5, "고2-2": null },
      current: { grade: 2, semester: 1 },
    });
    expect(ok).toMatchObject({ directGrades: { "고1-1": 2.5, "고2-2": null } });
    for (const bad of [
      { "고4-1": 3 },
      { "고1-1": 0 },
      { "고1-1": 10 },
      { "고1-1": "3" },
    ]) {
      expect(
        collectBody.safeParse({
          action: "summary",
          track: "고1",
          directGrades: bad,
        }).success,
      ).toBe(false);
    }
  });

  test("track 과 current 가 틀리면 거절한다", () => {
    expect(
      collectBody.safeParse({ action: "summary", track: "고4" }).success,
    ).toBe(false);
    expect(
      collectBody.safeParse({
        action: "summary",
        track: "고1",
        current: { grade: 4, semester: 1 },
      }).success,
    ).toBe(false);
  });
});

describe("collectBody upload-url, extract", () => {
  const upload = {
    action: "upload-url",
    fileName: "a.pdf",
    mimeType: "application/pdf",
    byteSize: 10,
    gradeLabel: "고1",
    semester: 1,
    consent: true,
  };

  test("upload-url 은 평평한 본문과 consent true 만 받는다", () => {
    expect(collectBody.safeParse(upload).success).toBe(true);
    expect(collectBody.safeParse({ ...upload, consent: false }).success).toBe(
      false,
    );
    expect(
      collectBody.safeParse({ action: "upload-url", upload }).success,
    ).toBe(false);
  });

  test("extract 는 uuid 를 trim 해서 받는다", () => {
    expect(
      collectBody.parse({ action: "extract", uploadId: ` ${ID} ` }),
    ).toEqual({
      action: "extract",
      uploadId: ID,
    });
    expect(
      collectBody.safeParse({ action: "extract", uploadId: "x" }).success,
    ).toBe(false);
  });

  test("모르는 action 은 거절한다", () => {
    expect(collectBody.safeParse({ action: "nope" }).success).toBe(false);
    expect(collectBody.safeParse(null).success).toBe(false);
  });
});
