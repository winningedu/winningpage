// rawRouteKey 와 RouteParamError 의 새 자리(hono/request.ts, hono/routeParam.ts)를 고정한다.

import { describe, expect, test } from "vitest";
import { rawRouteKey } from "#api/_lib/hono/request.js";
import { RouteParamError } from "#api/_lib/hono/routeParam.js";

describe("rawRouteKey", () => {
  test.each([
    ["/api/goal/summary", "goal/summary"],
    ["/api/goal/summary/", "goal/summary"],
    ["/api/goal/summary?x=1#h", "goal/summary"],
    ["/api/health", "health"],
  ])("%s 는 %s", (url, key) => {
    expect(rawRouteKey(url)).toBe(key);
  });

  test.each([
    undefined,
    "",
    "/other/x",
    "/api//x",
    "/api/goal/./x",
    "/api/goal/../x",
    "/api/goal\\x",
    "/api/goal%2Fx",
    "/api/[key]",
  ])("%s 는 거절한다", (url) => {
    expect(rawRouteKey(url)).toBeUndefined();
  });
});

describe("RouteParamError", () => {
  test("path 와 message 를 담고 이름은 RouteParamError 다", () => {
    const error = new RouteParamError("key", "알 수 없는 메뉴예요.");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("RouteParamError");
    expect(error.path).toBe("key");
    expect(error.message).toBe("알 수 없는 메뉴예요.");
  });
});
