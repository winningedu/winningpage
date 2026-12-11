// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  claimAutoReload,
  handlePreloadError,
  hasAutoReloaded,
} from "@/lib/version/reloadGuard";

const KEY = "vite-preload-error-reloaded";

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function breakStorage() {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
}

test("같은 대상은 60초 안에 다시 자동 새로고침하지 않는다", () => {
  expect(claimAutoReload("a", 60_000)).toBe("claimed");
  vi.advanceTimersByTime(59_999);
  expect(claimAutoReload("a", 60_000)).toBe("blocked");
  expect(claimAutoReload("b", 60_000)).toBe("claimed");
  vi.advanceTimersByTime(1);
  expect(claimAutoReload("a", 60_000)).toBe("claimed");
});

test("기간이 무한이면 한 번 새로고침한 대상은 계속 막는다", () => {
  claimAutoReload("a", Number.POSITIVE_INFINITY);
  vi.advanceTimersByTime(86_400_000);
  expect(hasAutoReloaded("a", Number.POSITIVE_INFINITY)).toBe(true);
  expect(claimAutoReload("a", Number.POSITIVE_INFINITY)).toBe("blocked");
});

test("깨진 저장값은 빈 기록으로 본다", () => {
  sessionStorage.setItem(KEY, "http://localhost/old-format");
  expect(claimAutoReload("a", 60_000)).toBe("claimed");
});

test("sessionStorage 를 못 쓰면 던지지 않고 unavailable 을 돌려준다", () => {
  breakStorage();
  expect(claimAutoReload("a", 60_000)).toBe("unavailable");
  expect(hasAutoReloaded("a", 60_000)).toBe(true);
});

function preloadError() {
  return new Event("vite:preloadError", { cancelable: true });
}

test("preloadError 는 한 번 새로고침하고 60초 안의 반복은 기본 동작에 맡긴다", () => {
  const reload = vi.fn();
  const first = preloadError();
  handlePreloadError(first, reload);
  expect(first.defaultPrevented).toBe(true);

  const second = preloadError();
  handlePreloadError(second, reload);
  expect(second.defaultPrevented).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});

test("preloadError 는 sessionStorage 를 못 써도 새로고침한다", () => {
  breakStorage();
  const reload = vi.fn();
  handlePreloadError(preloadError(), reload);
  expect(reload).toHaveBeenCalledTimes(1);
});
