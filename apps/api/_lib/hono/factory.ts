// Hono 앱과 미들웨어의 Env 타입과 팩토리. 인증 모드마다 Env 하나와 팩토리 하나를 둔다(관리자, 로그인 사용자, 콘솔, 인증 없음, cron).
// AdminEnv, UserEnv 는 DB 클라이언트를 담아 서버 전용이다. 브라우저와 나누는 것은 packages/shared/ 의 요청, 응답 스키마다.

import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { AdminAuditAction } from "@winning/shared/access-log/contract.js";
import { createFactory } from "hono/factory";
import type { readEffectivePermissions } from "#api/_lib/adminPermission.js";
import type { ResolvedConsoleActor } from "#api/_lib/console/actor.js";
import type { AuditDetail, UserEnv } from "#api/_lib/types.js";

/** 루트 앱 미들웨어(요청 로그, 오류 처리)가 읽는 값. 라우트 미들웨어가 채운다. */
export interface BaseVariables {
  /** 인증을 통과한 뒤에만 있다(요청 로그의 userId). */
  userId: string | undefined;
  /** 진입 요청에만 있다. 요청을 실제로 보낸 컨설턴트와, 진입을 허락한 학생. */
  entryConsultantId: string | undefined;
  entryStudentId: string | undefined;
  /** 미처리 예외(500) 문구와 console.error 라벨. 라우트 미들웨어가 맨 먼저 채운다. */
  unhandledMessage: string;
  logLabel: string;
  /** idempotency() 가 저장한 응답을 재생했을 때만 true. 관리자 감사 행이 meta.replay 로 남긴다. */
  idempotentReplay: boolean | undefined;
}

export interface BaseEnv {
  Variables: BaseVariables;
}

export interface AuditTarget extends AuditDetail {
  actor: { userId: string; email: string | null };
  /** 권한 판정에 요청한 메뉴 키(별칭 해석 전). */
  requestedKey: string;
  /** 라우트 경로 값. 대상 id 를 고르는 데 쓴다. */
  params: Record<string, string>;
  action?: AdminAuditAction;
}

export interface AdminEnv {
  Variables: BaseVariables & {
    /** auth user 모드에서만 있다. */
    user: User | undefined;
    token: string | undefined;
    /** 인증 직전에 만든다. 그 전에 끝나는 405, 시간대 400 은 환경 변수 없이도 응답한다. */
    supabaseAdmin: SupabaseClient;
    /** X-Time-Zone 헤더가 있고 유효할 때만 있다. */
    timeZone: string | undefined;
    /** 관리자 판정에서 읽은 실행자 인증 이메일(없으면 null). 관리자 판정을 통과한 뒤에만 있다. */
    userEmail: string | null | undefined;
    /** 관리자 본인의 fn_admin_effective_permissions 읽기. 권한 판정에 넘기면 같은 요청 안에서 한 번만 부른다. 관리자 판정을 통과한 뒤에만 있다. */
    effectivePermissions:
      | ReturnType<typeof readEffectivePermissions>
      | undefined;
    /** 관리자 판정과 권한 키가 정해진 뒤에만 있다. 관리자 앱의 adminAudit 이 응답 뒤에 쓴다. */
    audit: AuditTarget | undefined;
  };
}

/** 콘솔 라우트(consoleAuth 미들웨어 뒤). 인증과 콘솔 행위자 판정을 통과한 핸들러만 읽는다. */
export interface ConsoleEnv {
  Variables: UserEnv["Variables"] & {
    consoleActor: ResolvedConsoleActor;
  };
}

/** Vercel Cron 대상(cronRoute() 미들웨어 뒤). CRON_SECRET 확인을 통과한 핸들러만 읽는다. */
export interface CronEnv {
  Variables: BaseVariables & {
    supabaseAdmin: SupabaseClient;
    /** X-Time-Zone 헤더가 있고 유효할 때만 있다. */
    timeZone: string | undefined;
  };
}

/** 인증 없는 라우트(publicRoute() 미들웨어 뒤). DB 클라이언트는 처음 부를 때 만든다. userId 는 토큰을 직접 읽은 핸들러만 채운다. */
export interface PublicEnv {
  Variables: BaseVariables & {
    supabaseAdmin: () => SupabaseClient;
    /** X-Time-Zone 헤더가 있고 유효할 때만 있다. */
    timeZone: string | undefined;
  };
}

// 끝 슬래시 주소(/x/)는 /x 와 다른 경로다. 어떤 라우트와도 맞지 않아 problem 404 가 된다(405 도 아니다).
const defaultAppOptions = { strict: true };

export const baseFactory = createFactory<BaseEnv>({ defaultAppOptions });
export const adminFactory = createFactory<AdminEnv>({ defaultAppOptions });
export const userFactory = createFactory<UserEnv>({ defaultAppOptions });
export const consoleFactory = createFactory<ConsoleEnv>({ defaultAppOptions });
export const publicFactory = createFactory<PublicEnv>({ defaultAppOptions });
export const cronFactory = createFactory<CronEnv>({ defaultAppOptions });
