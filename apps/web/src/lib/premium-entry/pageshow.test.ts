// @vitest-environment jsdom
// 뒤로 가기로 되살아난 문서. 리스너는 모듈을 읽을 때 걸리므로 테스트마다 모듈을 새로 읽는다.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ENTRY_A,
  ENTRY_B,
  stubLocation,
} from "@/lib/premium-entry/entry.testkit";

let location: ReturnType<typeof stubLocation>;

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  location = stubLocation();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const store = (entry: object) =>
  sessionStorage.setItem("premium-entry", JSON.stringify(entry));

/** 문서를 새로 읽고, 되살리기를 흉내 내는 함수를 돌려준다. */
async function openDocument() {
  const listen = vi.spyOn(window, "addEventListener");
  const state = await import("@/lib/premium-entry/state");
  const listeners = listen.mock.calls
    .filter(([type]) => type === "pageshow")
    .map(([, listener]) => listener as EventListener);
  listen.mockRestore();
  const show = (persisted = true) => {
    const event = Object.assign(new Event("pageshow"), { persisted });
    for (const listener of listeners) listener(event);
  };
  return { state, show };
}

describe("되살아난 문서", () => {
  test.each([
    ["다른 학생의 진입", ENTRY_A, ENTRY_B],
    ["진입이 새로 생김", null, ENTRY_B],
    ["진입이 끝남", ENTRY_A, null],
  ])("그릴 때와 지금이 다르면 새로 읽는다: %s", async (_, before, after) => {
    if (before) store(before);
    const { show } = await openDocument();
    sessionStorage.clear();
    if (after) store(after);

    show();

    expect(location.reload).toHaveBeenCalledTimes(1);
  });

  test("진입이 바뀌는 중에 떠난 화면이면 새로 읽는다", async () => {
    store(ENTRY_A);
    const { state, show } = await openDocument();
    state.holdRequests();

    show();

    expect(location.reload).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["진입을 쓰지 않은 사람", null],
    ["같은 진입", ENTRY_A],
  ])("%s 의 뒤로 가기에서는 새로 읽지 않는다", async (_, entry) => {
    if (entry) store(entry);
    const { show } = await openDocument();

    show();

    expect(location.reload).not.toHaveBeenCalled();
  });

  test("처음 여는 화면에서는 새로 읽지 않는다", async () => {
    const { show } = await openDocument();
    store(ENTRY_B);

    show(false);

    expect(location.reload).not.toHaveBeenCalled();
  });
});
