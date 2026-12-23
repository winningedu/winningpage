// 멘토 지원서 라우트 테스트용 가짜 Supabase. 휴대폰 인증, 제출 기록, Storage 객체를 정해 두고 호출을 기록한다.

import { vi } from "vitest";

export interface ApplyDbState {
  /** 이 번호의 유효한 인증 행. null 이면 인증 없음. */
  verification: { id: string; verified_at: string } | null;
  /** 인증 소비 update 가 돌려줄 행 수. 0 이면 이미 소비된 것이다. */
  consumeRows: number;
  /** 이 번호의 직전 제출. */
  latestSubmit: { created_at: string } | null;
  /** mentor_applications 와 phone_verifications 의 count 조회 결과(열 이름 무관). */
  submitCount: number;
  attemptCount: number;
  /** Storage info() 결과. null 이면 객체 없음. */
  storageInfo: { size: number; contentType: string } | null;
  insertError: unknown;
  inserts: Record<string, unknown>[];
  consumed: string[];
  removed: string[];
  signedPaths: string[];
  /** 호출 순서. "read:테이블", "info", "insert" 등. */
  events: string[];
}

export function createApplyDbState(): ApplyDbState {
  return {
    verification: null,
    consumeRows: 1,
    latestSubmit: null,
    submitCount: 0,
    attemptCount: 0,
    storageInfo: null,
    insertError: null,
    inserts: [],
    consumed: [],
    removed: [],
    signedPaths: [],
    events: [],
  };
}

export function createFakeApplyDb(state: ApplyDbState) {
  return {
    from: (table: string) => {
      let counting = false;
      let updating = false;
      let inserting = false;
      let insertedRow: Record<string, unknown> = {};
      let updatedId: unknown;
      const chain: Record<string, unknown> = {};
      const result = () => {
        if (inserting) {
          state.events.push("insert");
          if (state.insertError)
            return { data: null, error: state.insertError };
          state.inserts.push(insertedRow);
          return { data: { id: "app-1" }, error: null };
        }
        if (updating) {
          state.events.push("consume");
          if (state.consumeRows > 0) state.consumed.push(String(updatedId));
          return {
            data: Array.from({ length: state.consumeRows }, () => ({
              id: "v1",
            })),
            error: null,
          };
        }
        state.events.push(`read:${table}`);
        if (counting) {
          return {
            data: null,
            count:
              table === "mentor_applications"
                ? state.submitCount
                : state.attemptCount,
            error: null,
          };
        }
        if (table === "phone_verifications") {
          return { data: state.verification, error: null };
        }
        return { data: state.latestSubmit, error: null };
      };
      chain.select = (_columns?: string, options?: { head?: boolean }) => {
        if (options?.head) counting = true;
        // 인증 소비는 update(...).is(...).select("id") 로 끝난다.
        return updating ? Promise.resolve(result()) : chain;
      };
      chain.insert = (row: Record<string, unknown>) => {
        inserting = true;
        insertedRow = row;
        return chain;
      };
      chain.update = () => {
        updating = true;
        return chain;
      };
      chain.eq = (column: string, value: unknown) => {
        if (updating && column === "id") updatedId = value;
        return chain;
      };
      for (const method of ["is", "not", "order", "limit"]) {
        chain[method] = () => chain;
      }
      // 개수 조회는 gte 로 끝난다. 쿼리 빌더처럼 바로 await 할 수 있게 값을 돌려준다.
      chain.gte = async () => result();
      chain.maybeSingle = async () => result();
      chain.single = async () => result();
      return chain;
    },
    storage: {
      from: () => ({
        info: async () => {
          state.events.push("info");
          return state.storageInfo
            ? { data: state.storageInfo, error: null }
            : { data: null, error: { message: "not found" } };
        },
        remove: async (paths: string[]) => {
          state.removed.push(...paths);
          return { error: null };
        },
        createSignedUploadUrl: vi.fn(async (path: string) => {
          state.signedPaths.push(path);
          return {
            data: {
              path,
              token: "tok",
              signedUrl: `https://storage.test/${path}`,
            },
            error: null,
          };
        }),
      }),
    },
  };
}
