// HTTP 를 넘지 않고 api 도메인 둘 이상이 쓰는 서버 타입. 한 도메인만 쓰는 타입은 그 도메인에, HTTP 를 넘는 타입은 shared/ 의 zod 스키마에 둔다.
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { BaseVariables } from "./hono/factory.js";

/** 로그인한 사용자 라우트(user() 미들웨어 뒤). 인증을 통과한 핸들러만 읽으므로 user, token 은 undefined 가 아니다. */
export interface UserEnv {
  Variables: BaseVariables & {
    user: User;
    token: string;
    supabaseAdmin: SupabaseClient;
    /** X-Time-Zone 헤더가 있고 유효할 때만 있다. */
    timeZone: string | undefined;
  };
}

/** 라우트 미들웨어(admin(), user(), publicRoute()) 공통 옵션. */
export interface RouteOptions {
  /** 미처리 예외(500) 응답 문구. 라우트마다 다르다. */
  unhandledMessage: string;
  /** console.error 라벨(응답 바디에는 영향 없음). */
  logLabel: string;
  /** 인증보다 먼저 거는 응답 헤더. 401, 403 같은 오류 응답에도 실린다. */
  headers?: Record<string, string>;
}

/** 인증 없는 라우트(publicRoute() 미들웨어 뒤). DB 클라이언트는 처음 부를 때 만든다. userId 는 토큰을 직접 읽은 핸들러만 채운다. */
export interface PublicEnv {
  Variables: BaseVariables & {
    supabaseAdmin: () => SupabaseClient;
    /** X-Time-Zone 헤더가 있고 유효할 때만 있다. */
    timeZone: string | undefined;
  };
}

/** 섹션 폼이 파일을 올리는 필드 하나. 키는 엔진 필드 키다(registry.drift.test.ts 가 브라우저 config 와 맞춘다). */
export interface UploadField {
  kind: "image" | "file";
  /** 저장 때 banners 버킷에서 옮겨 갈 폴더. */
  folder: string;
  /** 허용 확장자(점 없이 소문자). 파일 필드에만 쓴다. */
  accept?: readonly string[];
  /** 필드별 크기 한도(byte). 없으면 MAX_UPLOAD_BYTES. */
  maxBytes?: number;
}
