import { describe, expect, test } from "vitest";
import {
  localDateTimeIn,
  localDateTimeToUtc,
} from "#core/time/localDateTime.js";

describe("localDateTimeIn", () => {
  test("순간을 tz 의 datetime-local 값(분까지)으로 바꾼다", () => {
    expect(localDateTimeIn("2026-12-04T03:05:59Z", "Asia/Seoul")).toBe(
      "2026-12-04T12:05",
    );
    expect(localDateTimeIn(new Date("2026-12-04T03:05:00Z"), "UTC")).toBe(
      "2026-12-04T03:05",
    );
  });

  test("tz 에서 날짜가 바뀌면 그 날짜를 쓴다", () => {
    expect(localDateTimeIn("2026-12-04T15:30:00Z", "Asia/Seoul")).toBe(
      "2026-12-05T00:30",
    );
    expect(localDateTimeIn("2026-12-04T03:00:00Z", "America/New_York")).toBe(
      "2026-12-03T22:00",
    );
  });
});

describe("localDateTimeToUtc", () => {
  test("tz 의 datetime-local 값을 ISO Z 순간으로 바꾼다", () => {
    expect(localDateTimeToUtc("2026-12-04T12:05", "Asia/Seoul")).toBe(
      "2026-12-04T03:05:00.000Z",
    );
    expect(localDateTimeToUtc("2026-12-05T00:30", "Asia/Seoul")).toBe(
      "2026-12-04T15:30:00.000Z",
    );
    expect(localDateTimeToUtc("2026-07-01T09:00", "America/New_York")).toBe(
      "2026-07-01T13:00:00.000Z",
    );
    expect(localDateTimeToUtc("2026-12-01T09:00", "America/New_York")).toBe(
      "2026-12-01T14:00:00.000Z",
    );
  });

  test("localDateTimeIn 과 왕복하면 같은 값이다", () => {
    const value = localDateTimeIn("2026-03-08T12:34:00Z", "America/New_York");
    expect(
      localDateTimeIn(
        localDateTimeToUtc(value, "America/New_York"),
        "America/New_York",
      ),
    ).toBe(value);
  });

  test("서머타임으로 없는 시각은 그 뒤 실제 시각으로 옮긴다", () => {
    // 2026-03-08 02:30 은 뉴욕에 없다(02:00 에서 03:00 으로 건너뛴다).
    expect(localDateTimeToUtc("2026-03-08T02:30", "America/New_York")).toBe(
      "2026-03-08T07:30:00.000Z",
    );
  });

  test("형식이 아니면 던진다", () => {
    expect(() => localDateTimeToUtc("", "Asia/Seoul")).toThrow();
    expect(() => localDateTimeToUtc("2026-12-04", "Asia/Seoul")).toThrow();
  });
});
