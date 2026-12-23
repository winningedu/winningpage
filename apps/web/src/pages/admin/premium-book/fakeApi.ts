// 프리미엄 책자 화면 테스트용 api 대체. vi.mock 팩토리가 이 파일을 불러오므로 컴포넌트를 import 하지 않는다.

import type { Options } from "ky";
import type { ZodType } from "zod";

type Method = "GET" | "POST" | "PATCH" | "DELETE";
type RequestOptions = Pick<Options, "json" | "signal"> & {
  searchParams?: Record<string, string>;
};
type Handler = (options: RequestOptions) => unknown;

export class FakeApiError extends Error {
  readonly status: number | null;
  readonly code: string;
  readonly detail: string;
  readonly problem: Record<string, unknown> | undefined = undefined;
  constructor(init: { status: number | null; code: string; detail?: string }) {
    super(init.code);
    this.status = init.status;
    this.code = init.code;
    this.detail = init.detail ?? init.code;
  }
}

export const calls: {
  method: Method;
  path: string;
  options: RequestOptions;
}[] = [];
const handlers = new Map<string, Handler>();

function request(method: Method) {
  return (path: string, options: RequestOptions = {}) => {
    calls.push({ method, path, options });
    const run = async () => {
      const handler = handlers.get(`${method} ${path}`);
      if (!handler) throw new Error(`mock 없음: ${method} ${path}`);
      return handler(options);
    };
    return { json: async (schema: ZodType) => schema.parse(await run()), run };
  };
}

// vi.mock("@/lib/http/client", ...) 의 팩토리가 그대로 돌려주는 값
export const clientMock = {
  api: {
    get: request("GET"),
    post: request("POST"),
    patch: request("PATCH"),
    // 204 는 본문이 없어 await 만 한다.
    delete: (path: string, options: RequestOptions = {}) =>
      request("DELETE")(path, options).run(),
  },
  ApiError: FakeApiError,
};

export function on(method: Method, path: string, handler: unknown) {
  handlers.set(
    `${method} ${path}`,
    typeof handler === "function" ? (handler as Handler) : () => handler,
  );
}

export function resetApi() {
  calls.length = 0;
  handlers.clear();
}

export function callsTo(method: Method, path: string) {
  return calls.filter((c) => c.method === method && c.path === path);
}
