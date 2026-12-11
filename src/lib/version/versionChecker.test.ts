// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createVersionChecker } from "@/lib/version/versionChecker";

let visibility: DocumentVisibilityState = "visible";
const fetchMock = vi.fn<typeof fetch>();
let stop: () => void = () => {};

function serve(id: string) {
  fetchMock.mockImplementation(async () => Response.json({ id }));
}

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

function pageShow(persisted: boolean) {
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
}

async function started(runningId = "old") {
  const checker = createVersionChecker(runningId);
  stop = checker.start();
  await vi.advanceTimersByTimeAsync(0);
  return checker;
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
  vi.stubGlobal("fetch", fetchMock);
  serve("old");
});

afterEach(() => {
  stop();
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("id 가 다르면 그 id 를 갱신 대상으로 알린다", async () => {
  serve("new");
  const checker = createVersionChecker("old");
  const listener = vi.fn();
  checker.subscribe(listener);
  stop = checker.start();
  await vi.advanceTimersByTimeAsync(0);

  expect(checker.getPendingId()).toBe("new");
  expect(listener).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith("/version.json", {
    cache: "no-store",
  });
});

test("id 가 같으면 아무것도 하지 않는다", async () => {
  const checker = await started();
  expect(checker.getPendingId()).toBeNull();
});

test("롤백으로 실행 중인 id 가 다시 서빙되면 갱신 상태를 지운다", async () => {
  serve("new");
  const checker = await started();
  serve("old");
  await vi.advanceTimersByTimeAsync(120_000);
  expect(checker.getPendingId()).toBeNull();
});

test.each([
  ["네트워크 오류", () => Promise.reject(new TypeError("offline"))],
  ["404", async () => new Response("", { status: 404 })],
  ["JSON 아님", async () => new Response("<!doctype html>")],
  ["id 없음", async () => Response.json({})],
])("%s 는 상태를 바꾸지 않는다", async (_name, reply) => {
  serve("new");
  const checker = await started();
  fetchMock.mockImplementation(reply);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(checker.getPendingId()).toBe("new");
});

test("보이는 동안에만 2분마다 확인한다", async () => {
  await started();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(119_999);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetchMock).toHaveBeenCalledTimes(2);

  setVisibility("hidden");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("다시 보이면 바로 확인하고 interval 을 잇는다", async () => {
  await started();
  setVisibility("hidden");
  setVisibility("visible");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("bfcache 복원 pageshow 에서만 확인한다", async () => {
  await started();
  pageShow(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  pageShow(true);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("stop 하면 더 확인하지 않는다", async () => {
  await started();
  stop();
  setVisibility("visible");
  pageShow(true);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("첫 확인이 끝나기 전에는 첫 확인 완료가 거짓이다", async () => {
  const checker = createVersionChecker("old");
  expect(checker.getFirstCheckDone()).toBe(false);
  stop = checker.start();
  expect(checker.getFirstCheckDone()).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(checker.getFirstCheckDone()).toBe(true);
});

test("id 가 같아도 첫 확인이 끝나면 구독자에게 알린다", async () => {
  const checker = createVersionChecker("old");
  const listener = vi.fn();
  checker.subscribe(listener);
  stop = checker.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(checker.getPendingId()).toBeNull();
  expect(listener).toHaveBeenCalledTimes(1);
});

test("id 가 달라도 첫 확인이 끝나면 완료이고 알림은 한 번이다", async () => {
  serve("new");
  const checker = createVersionChecker("old");
  const listener = vi.fn();
  checker.subscribe(listener);
  stop = checker.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(checker.getFirstCheckDone()).toBe(true);
  expect(checker.getPendingId()).toBe("new");
  expect(listener).toHaveBeenCalledTimes(1);
});

test.each([
  ["네트워크 오류", () => Promise.reject(new TypeError("offline"))],
  ["404", async () => new Response("", { status: 404 })],
  ["JSON 아님", async () => new Response("<!doctype html>")],
])("첫 확인이 %s 로 실패해도 완료로 보고 갱신은 없다", async (_name, reply) => {
  fetchMock.mockImplementation(reply);
  const checker = createVersionChecker("old");
  stop = checker.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(checker.getFirstCheckDone()).toBe(true);
  expect(checker.getPendingId()).toBeNull();
});
