// 코칭 판정 엔진과 그 입력(자료 읽기, 문구, 학습진단 상세)이 함께 쓰는 서버 타입. HTTP 를 넘는 모양은 shared/console 의 zod 계약에 둔다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { vi } from "vitest";
import type { DiagnosisV3Scores } from "../../../src/lib/diagnosis-v3/index.js";
import type { EXECUTION_AREAS, READINESS_AREAS } from "./coaching.js";
import type { SERVICE_KEYS } from "./serviceUsage.js";

export type AreaCode =
  | (typeof EXECUTION_AREAS)[number]
  | (typeof READINESS_AREAS)[number];

export type AreaScores = Record<AreaCode, number>;

/**
 * 버전 태그가 있는 영역 점수. 영역 집합이 버전과 트랙마다 달라(v2 는 12영역 고정, v3 는 공통 7 + 트랙 6 + MIND 3)
 * 한 타입으로 묶지 않는다. 버전이 다른 두 값은 서로 비교하지 않는다.
 */
export type DiagnosisAreas =
  | { version: "v2"; areas: AreaScores }
  | { version: "v3"; scores: DiagnosisV3Scores };

export type GrowthAxisKey = "A" | "B" | "C" | "D" | "E";

export type GradeCurve = "rising" | "flat" | "falling" | "not_judgeable";

export type TopicFit = "fit" | "normal" | "off";

/** 학습진단 성적 흐름 코드 중 점수에 쓰는 것. 비교 자료 부족은 null 로 보낸다(결정 4). */
export type DiagnosisTrend = "up" | "flat" | "partial_down";

/** 성장설계 한 축의 판정과 기록 건수(연결표 r27). 고1 B 처럼 없어도 되는 항목은 optional. */
export interface GrowthAxisState {
  verdict: "confirmed" | "caution" | "none";
  count: number;
  required: number;
  optional?: boolean;
}

/** 학습진단 한 영역. 버전과 상관없이 소비처가 읽는 값만 담는다(이름, 점수, 쪽, 상태 이름, 보강 단계 문구). */
export interface DiagnosisViewArea {
  name: string;
  score: number;
  group: "execution" | "readiness";
  state: string;
  /** 영역의 첫 단계, 둘째 단계 순서. */
  steps: string[];
}

/** 학습진단의 버전 공통 값. v2 는 12영역 라벨에서, v3 는 payload.scores 에서 채운다. */
export interface DiagnosisOverview {
  urgency: "very_high" | "high" | "mid" | "low";
  /** 학습 실행 역량: v2 는 1쪽 6영역 평균, v3 는 1쪽 총점. */
  executionAvg: number;
  /** 학교생활 준비도: v2 는 2쪽 6영역 평균, v3 는 2쪽 총점. */
  readinessAvg: number;
  /** 1쪽 영역 뒤에 2쪽 영역 순서. */
  areas: DiagnosisViewArea[];
}

/** 서비스별 자료. 서비스를 쓰지 않으면 null. 자료가 없는 지표는 이 모양에 아예 없다(결정 4). */
export interface CoachingMetrics {
  used: Record<ServiceKey, boolean>;
  diagnosis: { areas: AreaScores; trend: DiagnosisTrend | null } | null;
  /** 버전 공통 학습진단 값. 없으면 diagnosis(v2)에서 읽는다. v3 는 이 값만 있다. */
  diagnosisView?: DiagnosisOverview | null;
  goal: {
    week: GoalWeek;
    /** 입력 내신 변화, 입력 모의고사 백분위 변화(연결표 r41, r42)를 0~100 으로 바꾼 값. */
    naesinChangeScore: number | null;
    mockChangeScore: number | null;
  } | null;
  growth: {
    axes: Record<GrowthAxisKey, GrowthAxisState | null>;
    curve: GradeCurve | null;
  } | null;
  performance: {
    avgScore: number | null;
    tasks: number;
    feedbackDone: number;
  } | null;
  inquiry: { topicFit: TopicFit | null; reportScore: number | null } | null;
  selfeval: { verifyScore: number | null } | null;
}

export type ServiceKey = (typeof SERVICE_KEYS)[number];

// hq 는 대행 세션 없이 본사 관리자가 직접 하는 일(fn_console_actor 는 돌려주지 않고 감사 로그에만 쓴다).
export type ConsoleActorKind = "homeroom" | "school_admin" | "hq_proxy" | "hq";

export interface ConsoleActor {
  kind: ConsoleActorKind;
  tenantId: string;
  /** 본사 대행(hq_proxy)이면 null. */
  teacherId: string | null;
  /** 담당 학급. 학교 관리자와 대행은 기관 전체라 비어 있다. */
  classIds: string[];
  /** 본사 대행 세션일 때만 값이 있다. */
  proxySessionId: string | null;
  mustChangePassword: boolean;
  /** 교사 로그인 아이디. 본사 대행이면 null. */
  loginId: string | null;
  /** 읽기 전용 사유(read_only)의 본사 대행. 공통 처리부가 쓰기 요청을 403 으로 막는다(결정 116). */
  readOnly: boolean;
}

export interface ConsoleAuditCtx {
  supabaseAdmin: SupabaseClient;
  userId?: string | undefined;
  user?: { email?: string | null | undefined } | undefined;
  console: ConsoleActor;
}

/** 하루 기록. 목표가 없는 날은 ideal 0. 시간 단위는 시간(소수 가능). */
export interface GoalDay {
  date: string;
  weekday: "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
  ideal: number;
  min: number;
  actual: number;
}

export interface GoalWeek {
  setDays: number;
  metDays: number;
  /** 목표 설정일이 없으면 null. */
  achievementPct: number | null;
}

export interface GoalRecord {
  record_date: string;
  study_hours: number;
  target_ideal_hours: number;
  target_min_hours: number;
}

/** goal_students.study_schedule 의 요일별 목표(monday ~ sunday). */
export type GoalSchedule = Record<
  string,
  { ideal?: unknown; min?: unknown } | undefined
>;

export interface KitState {
  /** auth.getUser(token) 를 부른 횟수. 이미 아는 사용자를 또 읽지 않는지 본다. */
  getUserCalls: number;
  user: { id: string; email: string } | null;
  actor: {
    kind: string;
    tenant_id: string | null;
    teacher_id: string | null;
    class_ids: string[];
    proxy_session_id: string | null;
    must_change_password: boolean | null;
  };
  rpc: Record<
    string,
    (args: Record<string, unknown>) => { data?: unknown; error?: unknown }
  >;
  /** select().eq()/in()/maybeSingle() 가 돌려줄 값. 필터는 컬럼별 값(배열 가능). */
  rows: Record<string, (filters: Record<string, unknown>) => unknown>;
  inserts: { table: string; row: Record<string, unknown> }[];
  /** upsert() 로 쓴 행과 충돌 열. 에러는 insertErrors 를 따른다. */
  upserts: {
    table: string;
    row: Record<string, unknown>;
    onConflict: string | undefined;
  }[];
  insertError: unknown;
  /** 테이블별 insert 에러. 있으면 insertError 보다 먼저 쓴다. */
  insertErrors: Record<string, unknown>;
  updates: {
    table: string;
    values: Record<string, unknown>;
    filters: Record<string, unknown>;
  }[];
  /** 테이블별 update 에러. 필터를 받아 에러를 돌려주면 그 update 가 실패한다. */
  updateErrors: Record<
    string,
    (filters: Record<string, unknown>) => unknown | undefined
  >;
  /** 테이블별 delete 에러. 있으면 그 테이블의 delete 가 실패한다. */
  deleteErrors: Record<string, unknown>;
  /** is(), not() 으로 건 조건. eq 와 달리 filters 에 섞지 않고 따로 쌓는다(기존 matchRows 가 모르는 키라서). */
  nullFilters: { table: string; method: "is" | "not"; args: unknown[] }[];
  /** delete() 를 건 테이블과 필터. */
  deletes: { table: string; filters: Record<string, unknown> }[];
  /** order() 로 정렬한 열. id 열이 없는 테이블을 id 로 정렬하는 실수를 테스트가 잡는 데 쓴다. */
  orders: { table: string; column: string }[];
  /** from() 마다 한 건. order(열, { ascending }) 와 limit(n) 을 건 경우 값이 채워진다. */
  reads: {
    table: string;
    orderBy?: { column: string; ascending: boolean };
    /** select(열 목록)에 준 문자열. */
    select?: string;
    /** select(열, 옵션)의 두 번째 인자. count, head 확인용. */
    selectOptions?: { count?: string; head?: boolean };
    limit?: number;
    /** range(from, to) 를 건 경우의 양 끝(포함). */
    range?: { from: number; to: number };
  }[];
  /** 호출 순서. "rpc:이름", "auth:동작", "insert:테이블". */
  events: string[];
  auth: {
    createUser: ReturnType<typeof vi.fn>;
    listUsers: ReturnType<typeof vi.fn>;
    getUserById: ReturnType<typeof vi.fn>;
    updateUserById: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
  };
}
