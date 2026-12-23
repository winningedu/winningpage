import type {
  ReportCh02,
  ReportRecordKind,
  ReportRole,
  ReportStepKey,
  ReportTagMap,
} from "@winning/core/selfeval/reportTypes.js";
import type { BodySentence } from "#api/_lib/selfeval/report/body.js";

export interface BodySentences {
  sentences: BodySentence[];
  /** 문단별 문장 목록(같은 객체). */
  paragraphs: BodySentence[][];
}

export interface Ch02Built {
  ch02: ReportCh02;
  tagMap: ReportTagMap;
  info: Map<string, RecordInfo>;
  /** 수기 id 에서 꼬리표. */
  memoTags: Map<string, string>;
  tagOf: (id: string) => string | null;
}

export interface ReportRecord {
  id: string;
  sourceProgram: "performance" | "deep" | "manual";
  entryKind: EntryKind | null;
  subject: string | null;
  courseName: string | null;
  topic: string | null;
  concept: string | null;
  method: string | null;
  result: string | null;
  limitation: string | null;
  numbers: unknown;
  sources: unknown;
  summary: string | null;
  reflection: string | null;
  recordStatus: RecordStatus;
  /** submitted_at ?? created_at */
  submittedAt: string;
  parentRecordId: string | null;
  /** 세션에서 고른 역할. 고르지 않았으면 null. */
  selectedRole: "core" | "support" | null;
}

export interface ReportMemo {
  id: string;
  /** yyyy-mm-dd */
  writtenAt: string;
  text: string;
}

export type LinkType =
  | "inherit"
  | "deepen"
  | "borrow_method"
  | "complement"
  | "background"
  | "area_extend"
  | "grade_continue";

/** 카드 한 장의 재료. error 면 읽기에 실패한 것이다(No.202). */
export type StageSource<T> =
  | { state: "ok"; value: T }
  | { state: "none" }
  | { state: "error" };

export interface BuildInput {
  /** 날짜 표기와 학년도 경계의 기준인 회원 시간대. */
  timeZone: string;
  session: SessionFacts;
  /** 최종본 sections 원문. 옛 모양이 섞여 있을 수 있다. */
  bodySections: unknown;
  charCount: { withSpace: number; withoutSpace: number };
  /** 최종 저장 시각(ISO). */
  savedAt: string;
  /** 표시 전 학년 원문(고1 등). */
  profileGrade: string | null;
  records: ReportRecord[];
  memos: ReportMemo[];
  links: ReportLink[];
  /** 자기평가서를 이미 저장한 과목(이번 세션 포함). */
  completedSubjects: string[];
  steps: Record<ReportStepKey, boolean>;
  stages: StageInputs;
  /** 검증의 고치면 좋은 곳 상위 항목 문장. 없으면 null. */
  topImprovement: string | null;
  /** 처음 만들 때 고정된 꼬리표. 없으면 새로 매긴다. */
  tagMap: ReportTagMap | null;
}

export interface ComposeNeed {
  id: string;
  kind: NeedKind;
  /** 모델에게 보이는 지시 한 줄. */
  instruction: string;
  /** 대조 기준이 되는 원문. 숫자와 인용은 이 안에 있어야 한다. */
  sources: string[];
  allowedTags: string[];
  /** 문장 번호(①)로 가리킬 수 있는 번호. */
  allowedNumbers: number[];
  /** 직접 인용 상한(글자). 기록 인용 30자, 관계 설명 인용 15자. */
  maxQuote: number;
  requiredTag?: string;
}

export interface RecordInfo {
  record: ReportRecord;
  tag: string;
  kind: ReportRecordKind;
  subject: string;
  writing: boolean;
  sentenceNumbers: number[];
  role: ReportRole;
  linkType: LinkType | null;
  /** 그 기록에 붙은 연계(라벨 대상일 때)의 강도와 확인 여부. */
  linkStrength: "explicit" | "implicit" | null;
  /** 주로 쓰인 항목(최빈값). */
  mainItem: string | null;
}

type EntryKind = "performance" | "deep" | "activity";

interface SessionFacts {
  academicYear: number;
  area: "subject" | "autonomy" | "club" | "career" | null;
  subject: string | null;
  activityName: string | null;
  gradeLabel: "고1" | "고2" | "고3" | null;
  targetChars: number | null;
  targetCharsMode: "with_space" | "without_space";
}

export type RecordStatus = "completed" | "in_progress" | "plan";

export interface ReportLink {
  fromRecordId: string;
  toRecordId: string;
  linkType: LinkType;
  strength: "explicit" | "implicit";
}

export interface StageInputs {
  /** 학습진단 최신 완료 결과의 학생용 요약 문장과 진단일(yyyy.mm.dd). */
  diagnosis: StageSource<{ sentence: string; date: string }>;
  /** 목표관리 문장. */
  goal: StageSource<{ sentence: string }>;
  /** 성장설계 한 줄. */
  growth: StageSource<{ sentence: string }>;
}

type NeedKind =
  | "summary"
  | "reason"
  | "relation"
  | "memo"
  | "memoReason"
  | "memoRate"
  | "next";
