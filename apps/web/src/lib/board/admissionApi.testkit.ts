// /api/board 합격사례, 합격률, 로고, 특목고 읽기를 쓰는 화면 테스트용 가짜 api. 스키마 파싱은 라우트 테스트와 훅 테스트가 맡는다.
// case 가 null 이면 그 글은 없는 것으로(404) 답하고, 경로를 key 로 부른 횟수와 인자를 calls 에 남긴다.

export interface AdmissionApiState {
  cases: unknown[];
  case: unknown;
  rates: unknown[];
  logos: unknown[];
  special: unknown[];
  specialTotal?: number;
  specialTypes?: string[];
  calls: { path: string; options: unknown }[];
}

interface ClientModule {
  ApiError: new (init: {
    status: number | null;
    code: string;
    detail: string;
  }) => Error;
}

export function admissionApiModule<M extends ClientModule>(
  original: M,
  state: AdmissionApiState,
): M {
  return {
    ...original,
    api: {
      get: (path: string, options?: unknown) => ({
        json: async () => {
          state.calls.push({ path, options });
          if (path === "board/admission-cases") return { items: state.cases };
          if (path === "board/acceptance-rates") return { items: state.rates };
          if (path === "board/admission-case-logos") {
            return { items: state.logos };
          }
          if (path === "board/special-highschool-cases") {
            return {
              items: state.special,
              total: state.specialTotal ?? state.special.length,
              types: state.specialTypes ?? [],
            };
          }
          if (path === "board/admission-case") {
            if (state.case === null) {
              throw new original.ApiError({
                status: 404,
                code: "NOT_FOUND",
                detail: "없음",
              });
            }
            return { item: state.case };
          }
          throw new Error(`예상하지 못한 경로: ${path}`);
        },
      }),
    },
  };
}
