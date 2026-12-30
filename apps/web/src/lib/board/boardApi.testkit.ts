// /api/board 칼럼 읽기를 쓰는 화면 테스트용 가짜 api. 스키마 파싱은 라우트 테스트와 훅 테스트가 맡는다.
// column 이 null 이면 그 글은 없는 것으로(404) 답한다.

export interface BoardApiState {
  columns: unknown[];
  categories: string[];
  column: unknown;
  /** 조회수 요청을 받아 본다. */
  post?: (path: string, body: unknown) => void;
}

interface ClientModule {
  ApiError: new (init: {
    status: number | null;
    code: string;
    detail: string;
  }) => Error;
}

export function boardApiModule<M extends ClientModule>(
  original: M,
  state: BoardApiState,
): M {
  return {
    ...original,
    api: {
      post: (path: string, options: { json: unknown }) => ({
        json: async () => {
          state.post?.(path, options.json);
          return { view_count: 1 };
        },
      }),
      get: (path: string) => ({
        json: async () => {
          if (path === "board/columns") return { items: state.columns };
          if (path === "board/column-categories") {
            return { items: state.categories };
          }
          if (path === "board/column") {
            if (state.column === null) {
              throw new original.ApiError({
                status: 404,
                code: "NOT_FOUND",
                detail: "없음",
              });
            }
            return { item: state.column };
          }
          throw new Error(`예상하지 못한 경로: ${path}`);
        },
      }),
    },
  };
}
