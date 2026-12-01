// /api/site 읽기를 쓰는 화면 테스트용 가짜 api 와 react-query 공급자.
// 경로를 옛 테이블 이름으로 풀어 state.rows 를 `{ items }` 로 돌려준다. 스키마 파싱은 라우트 테스트와 데이터 적합 검사가 맡는다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

export interface SiteApiState {
  rows: Record<string, unknown[]>;
  /** 이 테이블 조회는 실패한다. */
  failing: string[];
  /** 값이 있으면 해당 테이블 조회를 resolve 전까지 붙잡아 둔다(로딩 상태 재현). */
  held: Record<string, Promise<void>>;
}

const TABLE_BY_PATH: Record<string, string> = {
  "site/banners": "banners",
  "site/program-categories": "program_categories",
  "site/popups": "popups",
  "site/home-side-banners": "home_side_banners",
  "site/university-acceptances": "university_acceptances",
  "site/company-news-previews": "company_news",
  "site/notice-previews": "notices",
  "board/columns": "galleries",
  "site/home-section-copy": "home_section_copy",
  "site/home-mentors": "home_mentor_strategies",
};

interface BoardRowsOptions {
  searchParams?: { source?: string };
}

interface ClientModule {
  ApiError: new (init: {
    status: number | null;
    code: string;
    detail: string;
  }) => Error;
}

export function siteApiModule<M extends ClientModule>(
  original: M,
  state: SiteApiState,
): M {
  return {
    ...original,
    api: {
      get: (path: string, options?: BoardRowsOptions) => ({
        json: async () => {
          const table =
            options?.searchParams?.source ?? TABLE_BY_PATH[path] ?? path;
          await state.held[table];
          if (state.failing.includes(table)) {
            throw new original.ApiError({
              status: 500,
              code: "x",
              detail: "boom",
            });
          }
          return { items: state.rows[table] ?? [] };
        },
      }),
    },
  };
}

export function QueryTestProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
