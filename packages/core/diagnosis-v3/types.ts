// Shared contract of the v3 diagnosis engine: what the survey sends
// (DiagnosisV3Answers), what the server adds (DiagnosisV3Context), and what the
// engine returns (DiagnosisV3Document = machine scores + render pages).

import type { z } from "zod";
import type {
  MIND_CODES,
  P1_CODES,
  P2_CODES,
  QUESTION_IDS,
  SERVICE_CODES,
  TEMP_DIMS,
  TEMP_FACTORS,
  TRACK_CODES,
} from "#core/diagnosis-v3/codes.js";
import type {
  admissionBandSchema,
  areaScoreSchema,
  areaStateSchema,
  coverPageSchema,
  diagnosisV3DocumentSchema,
  diagnosisV3PagesSchema,
  diagnosisV3ScoresSchema,
  eventKindSchema,
  goalCellSchema,
  gradeLevelSchema,
  leverCodeSchema,
  likertSchema,
  mbtiTypeSchema,
  middleSubjectCodeSchema,
  mockSubjectCodeSchema,
  page1Schema,
  page2Schema,
  page3Schema,
  page4Schema,
  page5Schema,
  page6Schema,
  page7Schema,
  page8Schema,
  page9Schema,
  page10Schema,
  page11Schema,
  page16Schema,
  plannerPageSchema,
  planTaskSchema,
  prescriptionItemSchema,
  prescriptionSchema,
  prescriptionTableSchema,
  scheduleEventSchema,
  scoreBarSchema,
  serviceCardSchema,
  serviceFitSchema,
  studentTypeSchema,
  subjectCodeSchema,
  subjectVerdictSchema,
  tempRuleAreaSchema,
  textBlockSchema,
} from "#core/diagnosis-v3/document.js";

export type Likert = z.output<typeof likertSchema>;
export type SubjectCode = z.output<typeof subjectCodeSchema>;
export type MiddleSubjectCode = z.output<typeof middleSubjectCodeSchema>;
export type MockSubjectCode = z.output<typeof mockSubjectCodeSchema>;
export type EventKind = z.output<typeof eventKindSchema>;
export type ScheduleEvent = z.output<typeof scheduleEventSchema>;
export type MbtiType = z.output<typeof mbtiTypeSchema>;
export type GradeLevel = z.output<typeof gradeLevelSchema>;
export type AreaState = z.output<typeof areaStateSchema>;
export type AreaScore = z.output<typeof areaScoreSchema>;
export type StudentType = z.output<typeof studentTypeSchema>;
export type GoalCell = z.output<typeof goalCellSchema>;
export type SubjectVerdict = z.output<typeof subjectVerdictSchema>;
export type AdmissionBand = z.output<typeof admissionBandSchema>;
export type TempRuleArea = z.output<typeof tempRuleAreaSchema>;
export type LeverCode = z.output<typeof leverCodeSchema>;
export type ServiceFit = z.output<typeof serviceFitSchema>;
export type PlanTask = z.output<typeof planTaskSchema>;
export type PrescriptionItem = z.output<typeof prescriptionItemSchema>;
export type Prescription = z.output<typeof prescriptionSchema>;
export type DiagnosisV3Scores = z.output<typeof diagnosisV3ScoresSchema>;
export type ScoreBar = z.output<typeof scoreBarSchema>;
export type TextBlock = z.output<typeof textBlockSchema>;
export type PrescriptionTable = z.output<typeof prescriptionTableSchema>;
export type CoverPage = z.output<typeof coverPageSchema>;
export type Page1 = z.output<typeof page1Schema>;
export type Page2 = z.output<typeof page2Schema>;
export type Page3 = z.output<typeof page3Schema>;
export type Page4 = z.output<typeof page4Schema>;
export type Page5 = z.output<typeof page5Schema>;
export type Page6 = z.output<typeof page6Schema>;
export type Page7 = z.output<typeof page7Schema>;
export type Page8 = z.output<typeof page8Schema>;
export type Page9 = z.output<typeof page9Schema>;
export type Page10 = z.output<typeof page10Schema>;
export type Page11 = z.output<typeof page11Schema>;
export type PlannerPage = z.output<typeof plannerPageSchema>;
export type ServiceCard = z.output<typeof serviceCardSchema>;
export type Page16 = z.output<typeof page16Schema>;
export type DiagnosisV3Pages = z.output<typeof diagnosisV3PagesSchema>;
export type DiagnosisV3Document = z.output<typeof diagnosisV3DocumentSchema>;

export type TrackCode = (typeof TRACK_CODES)[number];

export type P1Code = (typeof P1_CODES)[number];

export type P2Code = (typeof P2_CODES)[TrackCode][number];

export type MindCode = (typeof MIND_CODES)[number];

export type AreaCode = P1Code | P2Code | MindCode;

export type TempDim = (typeof TEMP_DIMS)[number];

export type TempFactor = (typeof TEMP_FACTORS)[number];

export type ServiceCode = (typeof SERVICE_CODES)[number];

export type QuestionId = (typeof QUESTION_IDS)[number];

export interface OptionRow {
  readonly ordinal: number;
  readonly label: string;
  /** 14 D code; for q4 and q5 the 16 C value; null for q2 */
  readonly code: string | null;
  /** q10 and q12: the area an AREA: code maps to */
  readonly area?: AreaCode;
  /** 14 code EXCLUSIVE */
  readonly exclusive: boolean;
}

export type Plan = DiagnosisV3Scores["plan"];

type Computed = Extract<
  DiagnosisV3Scores["admission"],
  { readonly status: "COMPUTED" }
> & {
  /** 22 r72 numbers; diff = mine - cut in grades, positive means 부족 */
  /** BAND_PRECISION is appended when there is no 50% cut (spec r81) */
  readonly precisionNote: boolean;
  readonly comparison: {
    readonly cut50?: number;
    readonly cut70: number;
    readonly mine: number;
    readonly diff50?: number;
    readonly diff70: number;
  };
};

export type AdmissionResult =
  | Exclude<DiagnosisV3Scores["admission"], { readonly status: "COMPUTED" }>
  | Computed;

export interface ServicesResult {
  /** 07 C16-C21 candidate scope */
  readonly scope: "ALL" | "M3" | "NSU" | "G3LATE";
  /** 2 services; 1 only when exclusions leave a single candidate (중3, N수, 고3후기 without CALL) */
  readonly ranked: readonly [ServiceFit] | readonly [ServiceFit, ServiceFit];
  /** 07 B32: the care condition put CALL first */
  readonly counselPinned: boolean;
  /** spec row 114: the copy layer prefers the 고3/N수 copy rows when present */
  readonly preferTrackCopy: boolean;
}

export type TemperamentResult = DiagnosisV3Scores["temperament"] & {
  /** label per factor, the TEMP_F_<x>_<label> copy id suffix */
  readonly factorLabels: Readonly<Record<TempFactor, string>>;
  /** 4 candidates best first, for the hero sub line */
  readonly ranked: readonly TempDim[];
};

/** Scores plus the module results the page builders need beyond the scores layer. */
export interface Engine {
  readonly answers: DiagnosisV3Answers;
  readonly context: DiagnosisV3Context;
  readonly scores: DiagnosisV3Scores;
  readonly temperament: TemperamentResult;
  readonly admission: AdmissionResult;
  readonly services: ServicesResult;
}

export interface SheetRow {
  readonly r: number;
  readonly c: readonly (string | number | null)[];
}

/** YYYY-MM-DD, a calendar date in the member's profiles.time_zone. */
export type IsoDate = string;

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

/**
 * 1-based option ordinal. For 14_선택지코드 questions it is the 순번 (B column);
 * q2 follows 13 H6, q4 16 r6-r9, q5 16 r11-r17 (see options.ts).
 */
export type Ordinal = number;

/** Likert items by item number (index = No - 1) plus the trailing check item. */
export interface LikertBlock {
  readonly items: readonly Likert[];
  /** 17_신뢰도 V1 (q9), V3 (q20), V2 (q11), V4 (q23) */
  readonly verify: Likert;
}

/** q15 4-step cascade, the admission_results natural key. */
export interface AdmissionTarget {
  readonly universityKey: string;
  readonly departmentKey: string;
  readonly mainTrack: string;
  readonly admissionTrack: string;
  readonly subjectReflection: string | null;
}

/**
 * Answer payload keyed by 13_문항메타 question id. Optional fields are
 * optional questions or hidden ones; a hidden question must be absent.
 */
export interface DiagnosisV3Answers {
  readonly q1: Ordinal;
  readonly q2: Ordinal;
  readonly q3: Ordinal;
  /** q3 ordinal 1..3 only (13 H7): target university and major text */
  readonly q3Target?: { readonly university?: string; readonly major?: string };
  /** max 2, hidden when q3 is the 0-score option (13 H8) */
  readonly q3r?: readonly Ordinal[];
  readonly q4: Ordinal;
  readonly q5: Ordinal;
  /** overall average in the q4 grade system; M3: the server sets it from the six q6s scores */
  readonly q6: number;
  /** shown when 06 C51 is 사용; M3 enters six subjects (with 역사), all required */
  readonly q6s?: Readonly<Partial<Record<MiddleSubjectCode, number>>>;
  readonly q6r?: number;
  readonly q6m?: {
    /** exam month 3..11 */
    readonly month: number;
    readonly grades: Readonly<Partial<Record<MockSubjectCode, number>>>;
  };
  readonly q8?: Ordinal;
  /** hidden when q8 is FLOW:NA or absent */
  readonly q8s?: Ordinal;
  /** hidden when q8s is SUBJ:NA or absent */
  readonly q8d?: Ordinal;
  /** 15 items + V1 */
  readonly q9: LikertBlock;
  /** 6 items + V3 */
  readonly q20: LikertBlock;
  /** max 3 */
  readonly q10?: readonly Ordinal[];
  /** 12 track items + V2 */
  readonly q11: LikertBlock;
  /** max 3, ordinals of the track's q12 rows */
  readonly q12?: readonly Ordinal[];
  /** up to 3 dated events, or an exclusive choice; absent = 일정 없음 (13 H24) */
  readonly q13?: readonly ScheduleEvent[] | "NONE" | "UNKNOWN";
  readonly q21: { readonly weekday: Ordinal; readonly weekend: Ordinal };
  /** max 2 */
  readonly q14?: readonly Ordinal[];
  /** hidden for M3 */
  readonly q15?: AdmissionTarget;
  /** q16..q18 shown only with q15 */
  readonly q16?: Ordinal;
  readonly q17?: Ordinal;
  readonly q18?: Ordinal;
  /** absent = NONE (13 H31) */
  readonly q22?: MbtiType | "NONE";
  /** 35 items by item number (not display order) + V4 */
  readonly q23: LikertBlock;
}

// ---------------------------------------------------------------------------
// Context (server inputs)
// ---------------------------------------------------------------------------

export interface DiagnosisV3Context {
  readonly diagnosedAt: IsoDate;
  /** profiles.created_at as a date in the member's time zone; null falls back to diagnosedAt (07 B24) */
  readonly joinedAt: IsoDate | null;
  /** null when q15 is absent or nothing was found */
  readonly admission: {
    readonly cut50: number | null;
    readonly cut70: number | null;
    readonly competitionRate: number | null;
    readonly universityName: string;
    readonly unitName: string;
    readonly typeName: string;
    readonly year: number;
  } | null;
  readonly studentName: string | null;
  /** service codes the site does not offer (Schoolmentor: CALL); dropped from the 16p ranking */
  readonly excludedServices: readonly ServiceCode[];
}

// ---------------------------------------------------------------------------
// Scores (machine layer, code keys only)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Pages (render layer): final display strings per 22_리포트요소 row. A hidden
// element is an absent optional field or the other arm of a union. Copy
// strings keep their source markup (for example <br>) as COPY_TEXT has it.
// ---------------------------------------------------------------------------
