// 읽기 시작 순서를 보는 테스트 도우미. 테스트 파일에서만 import 한다.
// 고른 테이블의 읽기를 release() 가 불릴 때까지 붙잡아 두므로, 그 읽기가 끝나기 전에 다른 읽기가 시작됐는지(Promise.all 로 함께 시작했는지) 볼 수 있다.
// 이름은 "테이블" 이면 그 테이블의 모든 읽기, "테이블#2" 이면 그 테이블의 두 번째 읽기만 붙잡는다.

import type { createFakeAdmin } from "#api/_lib/console/consoleTestKit.js";

type FakeAdmin = ReturnType<typeof createFakeAdmin>;
type FakeChain = ReturnType<FakeAdmin["from"]>;

export interface ReadGate {
  admin: FakeAdmin;
  /** 붙잡아 둔 읽기를 모두 놓는다. */
  release: () => void;
}

export function gateReads(admin: FakeAdmin, names: string[]): ReadGate {
  let release: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  const gated = new Set(names);
  const counts = new Map<string, number>();
  const wrap = (chain: FakeChain): FakeChain => {
    const proxy: FakeChain = new Proxy(chain, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        if (prop === "then") {
          return (resolve: (r: unknown) => unknown) =>
            opened.then(() => value.call(target, resolve));
        }
        if (prop === "maybeSingle" || prop === "single") {
          return async () => {
            await opened;
            return value.call(target);
          };
        }
        return (...args: unknown[]) => {
          const next = value.apply(target, args);
          return next === target ? proxy : next;
        };
      },
    });
    return proxy;
  };
  return {
    admin: {
      ...admin,
      from: (table: string) => {
        const chain = admin.from(table);
        const nth = (counts.get(table) ?? 0) + 1;
        counts.set(table, nth);
        return gated.has(table) || gated.has(`${table}#${nth}`)
          ? wrap(chain)
          : chain;
      },
    },
    release,
  };
}
