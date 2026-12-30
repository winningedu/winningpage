// 학생 계정 진입 테스트의 가짜 DB 와 요청.

import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import {
  createRecorder,
  type HonoRoute,
} from "#api/_lib/adminRoute.testkit.js";

export const SESSION = "3f2b8c1e-9d4a-4b6e-8a1c-0e5d7f9a2b3c";
export const CONSULTANT = "consultant-1";
export const STUDENT = "student-1";

/** 컨설턴트의 토큰을 받고, 진입 확인 함수가 service 세션을 돌려주는 가짜. service 가 null 이면 줄이 없다. */
export function entryDb(
  service: string | null,
  tables: Parameters<typeof createRecorder>[0] = {},
  rpcs: Parameters<typeof createRecorder>[1] = {},
) {
  const recorder = createRecorder(tables, {
    fn_premium_entry_student: () => ({
      data: service ? [{ student_id: STUDENT, service }] : [],
      error: null,
    }),
    fn_program_access_state: () => ({
      data: [{ allowed: true, program_key: "suhaeng", reason: null }],
      error: null,
    }),
    ...rpcs,
  });
  const db = {
    ...recorder,
    auth: {
      getUser: async () => ({
        data: { user: { id: CONSULTANT } },
        error: null,
      }),
      admin: {
        getUserById: async (id: string) => ({
          data: { user: { id } },
          error: null,
        }),
      },
    },
  };
  return db;
}

/** 로그인 토큰과 진입 헤더를 실은 요청. */
export async function enter(
  app: HonoRoute["app"],
  path: string,
  options: { method?: string; body?: unknown; session?: string } = {},
) {
  const { method = "GET", body, session = SESSION } = options;
  const response = await app.request(path, {
    method,
    headers: {
      authorization: "Bearer consultant-token",
      "content-type": "application/json",
      [PREMIUM_ENTRY_HEADER]: session,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}
