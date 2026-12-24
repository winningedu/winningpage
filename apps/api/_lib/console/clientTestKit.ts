// 읽기 시작 순서를 보는 테스트 도우미(헬퍼 단위). 테스트 파일에서만 import 한다.
// 진짜 supabase 클라이언트에 fetch 만 바꿔 끼워, 요청한 테이블을 순서대로 기록하고 고른 읽기를 release() 가 불릴 때까지 붙잡아 둔다.
// 이름은 "테이블" 이면 그 테이블의 모든 읽기, "테이블#2" 이면 그 테이블의 두 번째 읽기만 붙잡는다. 응답은 언제나 빈 행 목록이다.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface GatedClient {
  admin: SupabaseClient;
  /** 지금까지 요청한 테이블(요청 순서). */
  tables: () => string[];
  /** 붙잡아 둔 읽기를 모두 놓는다. */
  release: () => void;
}

export function createGatedClient(names: string[]): GatedClient {
  let release: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  const gated = new Set(names);
  const requested: string[] = [];
  const counts = new Map<string, number>();
  const respond = () =>
    new Response("[]", {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  const admin = createClient("http://localhost:54321", "service-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input) => {
        const href =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const table = new URL(href).pathname.split("/").pop() ?? "";
        requested.push(table);
        const nth = (counts.get(table) ?? 0) + 1;
        counts.set(table, nth);
        return gated.has(table) || gated.has(`${table}#${nth}`)
          ? opened.then(respond)
          : Promise.resolve(respond());
      },
    },
  });
  return { admin, tables: () => [...requested], release };
}
