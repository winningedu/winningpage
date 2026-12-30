import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useListParams } from "@/hooks/useServerList";

function mount(path: string) {
  const seen: { q: string; page: number }[] = [];
  const hook = renderHook(
    () => {
      const list = useListParams();
      seen.push({ q: list.q, page: list.page });
      return { list, navigate: useNavigate() };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
      ),
    },
  );
  const go = (to: string) => act(() => void hook.result.current.navigate(to));
  const wait = () => act(() => void vi.advanceTimersByTime(300));
  // 조회에 실린 조합. 같은 조합이 이어지면 하나로 센다.
  const queries = () => [...new Set(seen.map((v) => `${v.q}|${v.page}`))];
  return { go, wait, queries, result: hook.result };
}

describe("useListParams", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("처음 들어올 때는 기다리지 않는다", () => {
    const { queries } = mount("/?q=a&page=3");

    expect(queries()).toEqual(["a|3"]);
  });

  test("q 와 page 가 함께 바뀌면 둘을 함께 바꾼다", () => {
    const { go, wait, queries } = mount("/?q=b");

    go("/?q=a&page=3");
    expect(queries()).toEqual(["b|1"]);
    wait();

    expect(queries()).toEqual(["b|1", "a|3"]);
  });

  test("검색어를 치는 동안 옛 검색어의 1쪽을 다시 읽지 않는다", () => {
    const { go, wait, queries } = mount("/?page=2");

    go("/?q=x");
    wait();

    expect(queries()).toEqual(["|2", "x|1"]);
  });

  test("검색어가 그대로면 쪽 이동은 바로 반영한다", () => {
    const { go, queries, result } = mount("/?q=a");

    go("/?q=a&page=2");
    expect(result.current.list.page).toBe(2);
    go("/?q=a&page=3");

    expect(queries()).toEqual(["a|1", "a|2", "a|3"]);
  });

  test("쪽을 옮긴 뒤 검색어를 쳐도 지금 쪽이 남아 있다", () => {
    const { go, queries, result } = mount("/?q=a");

    go("/?q=a&page=2");
    go("/?q=ab");

    expect(result.current.list.page).toBe(2);
    expect(queries()).toEqual(["a|1", "a|2"]);
  });
});
