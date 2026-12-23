// 온라인문의 라우트와 도우미 테스트용 가짜. 테이블 응답과 rpc 는 adminRoute.testkit 의 기록기를 쓰고, 인증과 Storage 를 더한다.
// 가짜 서비스 클라이언트 하나가 요청 인증(auth.getUser)과 DB, Storage 를 모두 맡는다.

import { vi } from "vitest";
import {
  createRecorder,
  type Respond,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

export interface QnaFakeOptions {
  tables?: Record<string, Respond>;
  rpcs?: Record<string, (args: Record<string, unknown>) => Result>;
  /** 토큰 인증이 돌려줄 회원 id. 기본 u1. */
  userId?: string;
}

/** 루트 앱에 붙인 영역 앱으로 요청한다. token 이 있으면 Bearer 로 싣는다. */
export async function callQna(
  app: {
    request: (
      input: string,
      init?: RequestInit,
    ) => Response | Promise<Response>;
  },
  method: string,
  path: string,
  options: { body?: unknown; token?: boolean } = {},
) {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = "Bearer good";
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await app.request(path, {
    method,
    headers,
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
}

export const USER_ID = "11111111-1111-4111-8111-111111111111";

export function createQnaFake(options: QnaFakeOptions = {}) {
  const recorder = createRecorder(options.tables, options.rpcs);
  const bucket = {
    info: vi.fn(async (_path: string) => ({
      data: { size: 0, contentType: "" } as unknown,
      error: null as unknown,
    })),
    remove: vi.fn(async (_paths: string[]) => ({
      data: [] as unknown,
      error: null as unknown,
    })),
    createSignedUrl: vi.fn(
      async (path: string, _seconds: number, _options?: unknown) => ({
        data: { signedUrl: `https://signed.test/${path}` } as unknown,
        error: null as unknown,
      }),
    ),
    createSignedUploadUrl: vi.fn(async (path: string, _options?: unknown) => ({
      data: {
        path,
        token: "tok",
        signedUrl: `https://upload.test/${path}?token=tok`,
      } as unknown,
      error: null as unknown,
    })),
  };
  const buckets: string[] = [];
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: options.userId ?? USER_ID } },
        error: null,
      }),
    },
    from: recorder.from,
    rpc: recorder.rpc,
    storage: {
      from: (name: string) => {
        buckets.push(name);
        return bucket;
      },
    },
  };
  return { client, recorder, bucket, buckets };
}
