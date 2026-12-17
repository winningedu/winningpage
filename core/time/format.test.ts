import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatDateTimeDotted,
  lastUsableDay,
} from "#core/time/format.js";
import * as zone from "#core/time/zone.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("formatDate", () => {
  it("지정한 시간대의 YYYY-MM-DD 를 낸다", () => {
    expect(formatDate("2026-11-22T15:00:00Z", "Asia/Seoul")).toBe("2026-11-23");
    expect(formatDate(new Date("2026-11-22T15:00:00Z"), "UTC")).toBe(
      "2026-11-22",
    );
  });

  it("시간대를 생략하면 브라우저 시간대를 쓴다", () => {
    vi.spyOn(zone, "browserTimeZone").mockReturnValue("Asia/Seoul");
    expect(formatDate("2026-11-22T15:00:00Z")).toBe("2026-11-23");
  });
});

describe("lastUsableDay", () => {
  it("현지 자정 값은 전날을 마지막 이용일로 낸다", () => {
    expect(lastUsableDay("2026-12-31T15:00:00Z", "Asia/Seoul")).toBe(
      "2026-12-31",
    );
  });

  it("자정이 아닌 값은 그날을 마지막 이용일로 낸다", () => {
    expect(lastUsableDay("2026-12-01T05:30:00Z", "Asia/Seoul")).toBe(
      "2026-12-01",
    );
  });

  it("월 말일 자정 값은 말일을 낸다", () => {
    expect(lastUsableDay("2026-11-30T15:00:00Z", "Asia/Seoul")).toBe(
      "2026-11-30",
    );
    expect(lastUsableDay("2026-03-01T00:00:00Z", "UTC")).toBe("2026-02-28");
  });

  it("연 말일 자정 값은 12월 31일을 낸다", () => {
    expect(lastUsableDay("2027-01-01T00:00:00Z", "UTC")).toBe("2026-12-31");
  });

  it("시간대를 생략하면 브라우저 시간대를 쓴다", () => {
    vi.spyOn(zone, "browserTimeZone").mockReturnValue("Asia/Seoul");
    expect(lastUsableDay(new Date("2026-12-31T15:00:00Z"))).toBe("2026-12-31");
  });
});

describe("formatDateTime", () => {
  it("YYYY-MM-DD HH:mm 24시간 표기로 낸다", () => {
    expect(formatDateTime("2026-11-22T15:05:00Z", "Asia/Seoul")).toBe(
      "2026-11-23 00:05",
    );
    expect(formatDateTime("2026-11-23T13:09:00Z", "Asia/Seoul")).toBe(
      "2026-11-23 22:09",
    );
  });

  it("자정은 24 가 아니라 00 이다", () => {
    expect(formatDateTime("2026-11-23T00:00:00Z", "UTC")).toBe(
      "2026-11-23 00:00",
    );
  });

  it("시간대를 생략하면 브라우저 시간대를 쓴다", () => {
    vi.spyOn(zone, "browserTimeZone").mockReturnValue("America/New_York");
    expect(formatDateTime("2026-11-23T05:30:00Z")).toBe("2026-11-23 00:30");
  });
});

describe("formatDateTimeDotted", () => {
  it("2026. 12. 10. 22:09 모양으로 낸다", () => {
    expect(formatDateTimeDotted("2026-12-10T13:09:00Z", "Asia/Seoul")).toBe(
      "2026. 12. 10. 22:09",
    );
  });

  it("월과 일은 두 자리, 자정은 24 가 아니라 00 이다", () => {
    expect(formatDateTimeDotted("2026-01-02T15:00:00Z", "Asia/Seoul")).toBe(
      "2026. 01. 03. 00:00",
    );
  });

  it("UTC 날짜와 시간대 날짜가 다르면 시간대 날짜를 쓴다", () => {
    expect(formatDateTimeDotted("2026-12-31T16:30:00Z", "Asia/Seoul")).toBe(
      "2027. 01. 01. 01:30",
    );
  });

  it("시간대를 생략하면 브라우저 시간대를 쓴다", () => {
    vi.spyOn(zone, "browserTimeZone").mockReturnValue("America/New_York");
    expect(formatDateTimeDotted("2026-11-23T05:30:00Z")).toBe(
      "2026. 11. 23. 00:30",
    );
  });
});
